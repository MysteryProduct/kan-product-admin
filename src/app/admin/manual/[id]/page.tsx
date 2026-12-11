'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import NoAccess from '@/components/layout/NoAccess';
import { ArticleBody, HelpIcon, HelpSearch, ManualFailed, ManualLoading, SearchResults, TopicLink } from '@/components/help/manual-ui';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { usePageCrumb } from '@/lib/page-crumb';
import { guidePage, MANUAL_PATH } from '@/manual/guides';
import { articleGroups, pageTitle, searchArticles } from '@/manual/library';
import { useManual } from '@/manual/useManual';

export default function ManualArticlePage() {
  const { id } = useParams<{ id: string }>();
  const [query, setQuery] = useState('');
  const { all, articles, status, retry } = useManual(true);
  const wide = useMediaQuery('(min-width: 1024px)');
  const article = articles.find((item) => item.id === id);
  usePageCrumb({ back: { label: 'คู่มือการใช้งาน', href: MANUAL_PATH }, current: article?.title ?? 'คู่มือ' });

  // A retry replaces what held focus: the page it loads takes focus on its heading.
  const retried = useRef(false);
  useEffect(() => {
    if (status !== 'ready' || !retried.current) return;
    retried.current = false;
    const heading = document.querySelector<HTMLElement>('.ka-page-area :is(h1, h2)');
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, [status]);
  const tryAgain = () => {
    retried.current = true;
    retry();
  };

  if (status === 'failed') return <div className="ka-manual"><ManualFailed onRetry={tryAgain} /></div>;
  if (status === 'loading') return <div className="ka-manual"><ManualLoading /></div>;
  if (!article) {
    if (all?.some((item) => item.id === id)) return <NoAccess />;
    return (
      <div className="ka-manual">
        <h1>ไม่พบหัวข้อนี้</h1>
        <p>หัวข้ออาจถูกย้ายหรือเปลี่ยนชื่อ</p>
        <p><Link className="ka-btn" href={MANUAL_PATH}>ไปหน้าแรกคู่มือ</Link></p>
      </div>
    );
  }

  const page = guidePage(article.page);
  const contents = articleGroups(articles).map((group) => (
    <section key={group.key}>
      <p className="ka-manual-toc__title">{group.title}</p>
      {group.articles.map((item) => <TopicLink key={item.id} article={item} current={item.id === article.id} />)}
    </section>
  ));
  return (
    <div className="ka-manual-article">
      <nav className="ka-manual-toc" aria-label="สารบัญคู่มือ">
        <HelpSearch value={query} onChange={setQuery} />
        {query.trim() ? (
          <SearchResults results={searchArticles(articles, query)} query={query} pageTitleOf={pageTitle} onClear={() => setQuery('')} />
        ) : wide ? (
          contents
        ) : (
          <details key={article.id} className="ka-manual-toc__list">
            <summary>สารบัญ<HelpIcon name="right" /></summary>
            {contents}
          </details>
        )}
      </nav>
      <article className="ka-manual-article__main">
        <header className="ka-manual__row">
          <div>
            <p className="ka-help-cap">{pageTitle(article)}</p>
            <h1>{article.title}</h1>
          </div>
          {page && <Link className="ka-btn" href={page.path}>ไปหน้า{page.title}</Link>}
        </header>
        <ArticleBody article={article} articles={articles} full />
      </article>
    </div>
  );
}
