'use client';

import { useState } from 'react';
import { HelpIcon, HelpSearch, ManualFailed, ManualLoading, SearchResults, TopicLink } from '@/components/help/manual-ui';
import Link from 'next/link';
import { MANUAL_PATH } from '@/manual/guides';
import { articleGroups, pageTitle, searchArticles } from '@/manual/library';
import { useManual } from '@/manual/useManual';

/** The sales flow; a card links to its article once that article exists and this employee may read it. */
const FLOW = [
  { title: 'ผลิตสินค้า', result: 'ได้สินค้าพร้อมขาย', article: 'job-order-create' },
  { title: 'สร้างใบสั่งขาย', result: 'กันสินค้าไว้', article: 'sale-order-create' },
  { title: 'อนุมัติ', result: 'ยืนยันการขาย', article: 'sale-order-approve' },
  { title: 'รับชำระเงิน', result: 'ออกใบเสร็จ', article: 'receive-payment' },
];
const SETUP_ARTICLE = 'setup-order';

export default function ManualPage() {
  const [query, setQuery] = useState('');
  const { articles, status, retry } = useManual(true);
  const has = (id: string) => articles.some((article) => article.id === id);

  return (
    <div className="ka-manual">
      <header className="ka-manual__top">
        <h1>คู่มือการใช้งาน</h1>
        <HelpSearch value={query} onChange={setQuery} />
      </header>
      {status === 'failed' ? <ManualFailed onRetry={retry} />
      : status === 'loading' ? <ManualLoading />
      : query.trim() ? (
        <SearchResults results={searchArticles(articles, query)} query={query} pageTitleOf={pageTitle} onClear={() => setQuery('')} />
      ) : (
        <>
          <section>
            <div className="ka-manual__row">
              <h2 className="ka-help-h2">งานขายทำงานอย่างไร</h2>
              {has(SETUP_ARTICLE) && <Link className="ka-btn" href={`${MANUAL_PATH}/${SETUP_ARTICLE}`}>เตรียมข้อมูลก่อนเริ่มขาย</Link>}
            </div>
            <ol className="ka-manual__flow">
              {FLOW.map((card, index) => {
                const inner = <><b>{card.title}</b><span>{card.result}</span></>;
                return (
                  <li key={card.title}>
                    {has(card.article) ? <Link href={`${MANUAL_PATH}/${card.article}`}>{inner}</Link> : <div>{inner}</div>}
                    {index < FLOW.length - 1 && <HelpIcon name="right" />}
                  </li>
                );
              })}
            </ol>
          </section>
          <div className="ka-manual__groups">
            {articleGroups(articles).map((group) => (
              <section key={group.key}>
                <h2 className="ka-help-h2">{group.title}</h2>
                <div className="ka-help-topics">
                  {group.articles.map((article) => <TopicLink key={article.id} article={article} />)}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
