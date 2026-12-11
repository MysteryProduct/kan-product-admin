'use client';

import { useEffect, useRef } from 'react';
import Modal from '@/components/Modal';
import { useHelp } from '@/contexts/HelpContext';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { MANUAL_PATH } from '@/manual/guides';
import { articlesOn, pageTitle, searchArticles } from '@/manual/library';
import { useManual } from '@/manual/useManual';
import { ArticleBody, HelpIcon, HelpSearch, ManualFailed, ManualLoading, SearchResults, TopicLink } from './manual-ui';

/** What takes Esc before the panel does: a dialog, a menu, an open list, the sidebar opened over the page. */
const ABOVE = '[role="dialog"]:not(#ka-help-panel), [role="menu"], [role="combobox"][aria-expanded="true"], [data-takes-esc]';

/** This page's help: docked beside the page, over it on narrower screens, a bottom sheet on phones. */
export default function HelpPanel() {
  const help = useHelp();
  const isPhone = useIsPhone();
  const open = help?.open ?? false;
  const { articles, status, retry } = useManual(open);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const close = help?.close;
  const articleId = help?.articleId ?? null;

  useEffect(() => {
    if (!open || isPhone || !close) return;
    headingRef.current?.focus();
    let blocked = false;
    // Read before anything handles the key: what is open now gets this Esc.
    const before = (event: KeyboardEvent) => {
      if (event.key === 'Escape') blocked = document.querySelector(ABOVE) !== null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !blocked && !event.defaultPrevented) close();
    };
    window.addEventListener('keydown', before, true);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', before, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, isPhone, close]);

  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0);
  }, [articleId]);

  if (!help || !help.guide || !open) return null;

  const { guide, query, setQuery, showArticle } = help;
  const article = articleId ? articles.find((item) => item.id === articleId) : undefined;
  const inArticle = articleId !== null && (article !== undefined || status !== 'ready');
  const onPage = articlesOn(articles, guide.page.key);
  const groups = [
    { title: 'ทำงานในหน้านี้', items: onPage.filter((item) => item.kind === 'task') },
    { title: 'ความรู้ประกอบ', items: onPage.filter((item) => item.kind === 'knowledge') },
  ].filter((group) => group.items.length > 0);

  // The button that was clicked goes away with its view, so keep focus inside the panel.
  const openArticle = (id: string | null) => {
    showArticle(id);
    requestAnimationFrame(() => headingRef.current?.focus());
  };

  const title = article?.title ?? guide.page.title;
  const eyebrow = article ? pageTitle(article) : 'วิธีใช้';
  const back = inArticle && (
    <button type="button" className="ka-btn ka-btn--ghost ka-btn--icon" aria-label="กลับไปหัวข้อทั้งหมด" onClick={() => openArticle(null)}>
      <HelpIcon name="back" />
    </button>
  );
  const body =
    status === 'failed' ? <ManualFailed onRetry={retry} text="งานที่กรอกไว้ยังอยู่ครบ" />
    : status === 'loading' ? <ManualLoading />
    : article ? <ArticleBody article={article} articles={articles} onOpen={openArticle} />
    : (
      <>
        <HelpSearch value={query} onChange={setQuery} />
        {query.trim() ? (
          <SearchResults results={searchArticles(articles, query)} query={query} pageTitleOf={pageTitle} onOpen={openArticle} onClear={() => setQuery('')} />
        ) : (
          groups.map((group) => (
            <section key={group.title}>
              <h3 className="ka-help-h3">{group.title}</h3>
              <div className="ka-help-topics">
                {group.items.map((item) => <TopicLink key={item.id} article={item} onOpen={openArticle} />)}
              </div>
            </section>
          ))
        )}
      </>
    );
  const fullManual = (
    <a className="ka-btn ka-btn--ghost" href={article ? `${MANUAL_PATH}/${article.id}` : MANUAL_PATH} target="_blank" rel="noopener">
      <HelpIcon name="book" />
      เปิดคู่มือฉบับเต็ม
    </a>
  );

  if (isPhone)
    return (
      <Modal isOpen onClose={help.close} title={title} placement="sheet" size="compact" closeLabel="ปิดวิธีใช้" className="ka-help-sheet" media={back || undefined} eyebrow={<p className="ka-help-cap">{eyebrow}</p>} footer={fullManual}>
        <div ref={bodyRef} className="ka-help-body">
          <span ref={headingRef} tabIndex={-1} className="sr-only">{title}</span>
          {body}
        </div>
      </Modal>
    );

  return (
    <aside id="ka-help-panel" className="ka-help-panel" aria-labelledby="ka-help-title">
      <div className="ka-help__head">
        {back}
        <div className="ka-help__titles">
          <p className="ka-help-cap">{eyebrow}</p>
          <h2 ref={headingRef} id="ka-help-title" tabIndex={-1}>{title}</h2>
        </div>
        <button type="button" className="ka-btn ka-btn--ghost ka-btn--icon" aria-label="ปิดวิธีใช้" onClick={help.close}>
          <HelpIcon name="close" />
        </button>
      </div>
      <div ref={bodyRef} className="ka-help__scroll ka-help-body">{body}</div>
      <div className="ka-help__foot">{fullManual}</div>
    </aside>
  );
}
