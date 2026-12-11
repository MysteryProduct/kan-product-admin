'use client';

import { Fragment, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import Modal from '@/components/Modal';
import { MANUAL_PATH } from '@/manual/guides';
import type { ManualArticle, ManualImage } from '@/manual/types';

const PATHS = {
  help: 'M9.9 9a2.2 2.2 0 1 1 3.3 1.9c-.8.4-1.2 1-1.2 1.9v.2M12 16.5h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  close: 'M6 6l12 12M18 6 6 18',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  right: 'm9 5 7 7-7 7',
  back: 'm15 5-7 7 7 7',
  book: 'M12 6.5C10.5 5.3 8.4 4.8 4 5v13c4.4-.2 6.5.3 8 1.5 1.5-1.2 3.6-1.7 8-1.5V5c-4.4-.2-6.5.3-8 1.5ZM12 6.5v13',
  check: 'm5 12 5 5L20 7',
  info: 'M12 11v5M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  warn: 'M12 9v4M12 17h.01M10.3 3.7 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z',
  zoom: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  image: 'M4 5h16v14H4zm0 11 5-5 4 4 3-3 4 4',
};

export function HelpIcon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** "**label**" in content becomes a bold screen label. */
export function RichText({ text }: { text: string }) {
  return text.split('**').map((part, index) => <Fragment key={index}>{index % 2 ? <b>{part}</b> : part}</Fragment>);
}

/** How an article link opens: inside the panel (a button) or as a page of the manual. */
type Open = ((id: string) => void) | undefined;

export function TopicLink({ article, caption, current, onOpen }: { article: ManualArticle; caption?: string; current?: boolean; onOpen?: Open }) {
  const inner = (
    <>
      <span className="ka-help-topic__text">
        {article.title}
        {caption && <span className="ka-help-cap">{caption}</span>}
      </span>
      <HelpIcon name="right" />
    </>
  );
  return onOpen ? (
    <button type="button" className="ka-help-topic" onClick={() => onOpen(article.id)}>{inner}</button>
  ) : (
    <Link href={`${MANUAL_PATH}/${article.id}`} className="ka-help-topic" aria-current={current ? 'page' : undefined}>{inner}</Link>
  );
}

export function ArticleLink({ article, onOpen }: { article: ManualArticle; onOpen?: Open }) {
  return onOpen ? (
    <button type="button" className="ka-help-link" onClick={() => onOpen(article.id)}>{article.title}</button>
  ) : (
    <Link href={`${MANUAL_PATH}/${article.id}`} className="ka-help-link">{article.title}</Link>
  );
}

export function HelpSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="ka-help-search" role="search">
      <HelpIcon name="search" />
      <input ref={inputRef} type="search" aria-label="ค้นหาในคู่มือ" placeholder="ค้นหาในคู่มือ" autoComplete="off" value={value} onChange={(event) => onChange(event.target.value)} />
      {value && (
        <button type="button" aria-label="ล้างคำค้น" onClick={() => { onChange(''); inputRef.current?.focus(); }}><HelpIcon name="close" /></button>
      )}
    </div>
  );
}

function HelpMessage({ icon, tone, title, text, action }: { icon: keyof typeof PATHS; tone?: 'danger'; title: string; text: string; action: ReactNode }) {
  return (
    <div className="ka-help-msg" data-tone={tone} role={tone ? 'alert' : 'status'}>
      <HelpIcon name={icon} />
      <strong>{title}</strong>
      <span>{text}</span>
      {action}
    </div>
  );
}

/** A button that goes away when clicked hands focus to something that stays in the same help region. */
function keepFocus(event: MouseEvent<HTMLElement>, target: string) {
  const region = event.currentTarget.closest<HTMLElement>('.ka-manual-toc, .ka-manual, #ka-help-panel, [role="dialog"]');
  const stays = region?.querySelector<HTMLElement>(target) ?? region;
  if (!stays) return;
  if (stays === region && !stays.hasAttribute('tabindex')) stays.tabIndex = -1;
  stays.focus();
}

export function SearchResults({ results, query, pageTitleOf, onOpen, onClear }: {
  results: ManualArticle[]; query: string; pageTitleOf: (article: ManualArticle) => string; onOpen?: Open; onClear: () => void;
}) {
  if (!results.length)
    return (
      <HelpMessage
        icon="search"
        title={`ไม่พบ “${query.trim()}”`}
        text="ลองใช้คำอื่น"
        action={<button type="button" className="ka-btn" onClick={(event) => { keepFocus(event, 'input[type="search"]'); onClear(); }}>ล้างคำค้น</button>}
      />
    );
  return (
    <div>
      <p className="ka-help-cap" role="status">พบ {results.length.toLocaleString('th-TH')} หัวข้อ</p>
      <div className="ka-help-topics">
        {results.map((article) => <TopicLink key={article.id} article={article} caption={pageTitleOf(article)} onOpen={onOpen} />)}
      </div>
    </div>
  );
}

export function ManualLoading() {
  return (
    <div className="ka-help-skel" role="status">
      <span className="sr-only">กำลังโหลดคู่มือ…</span>
      {[40, 100, 85, 100, 70].map((width, index) => <span key={index} className="ka-skel" style={{ width: `${width}%` }} aria-hidden="true" />)}
    </div>
  );
}

export function ManualFailed({ onRetry, text = 'ตรวจการเชื่อมต่อ แล้วลองใหม่' }: { onRetry: () => void; text?: string }) {
  return (
    <HelpMessage
      icon="warn"
      tone="danger"
      title="โหลดคู่มือไม่สำเร็จ"
      text={text}
      action={<button type="button" className="ka-btn" onClick={(event) => { keepFocus(event, '#ka-help-title'); onRetry(); }}>ลองใหม่</button>}
    />
  );
}

function StepImage({ image }: { image: ManualImage }) {
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [large, setLarge] = useState(false);
  if (failed)
    return (
      <div className="ka-help-shot ka-help-shot--failed">
        <HelpIcon name="image" />
        โหลดภาพไม่สำเร็จ
        <button type="button" className="ka-btn ka-btn--sm" onClick={() => { setFailed(false); setAttempt((count) => count + 1); }}>ลองใหม่</button>
      </div>
    );
  return (
    <>
      <button type="button" className="ka-help-shot" autoFocus={attempt > 0} onClick={() => setLarge(true)} aria-label={`ขยายภาพ ${image.alt}`}>
        <Image key={attempt} src={image.src} alt="" width={image.width} height={image.height} sizes="720px" onError={() => setFailed(true)} />
        <span className="ka-help-shot__zoom" aria-hidden="true"><HelpIcon name="zoom" /></span>
      </button>
      <Modal isOpen={large} onClose={() => setLarge(false)} title={image.alt} size="xl" closeLabel="ปิดภาพ">
        <Image src={image.src} alt={image.alt} width={image.width} height={image.height} className="h-auto w-full" />
      </Modal>
    </>
  );
}

/** An article's body, the same in the panel and on the manual page. `full` adds the reference tables. */
export function ArticleBody({ article, articles, onOpen, full = false }: { article: ManualArticle; articles: ManualArticle[]; onOpen?: Open; full?: boolean }) {
  const find = (id: string | undefined) => articles.find((other) => other.id === id);
  const next = find(article.next);
  return (
    <div className="ka-help-article">
      {article.intro && <p><RichText text={article.intro} /></p>}
      {article.requires && (
        <div className="ka-help-note" data-tone="info">
          <HelpIcon name="info" />
          <div>
            <strong>สิ่งที่ต้องมีก่อน</strong>
            {article.requires.map((need) => {
              const target = find(need.article);
              return (
                <span key={need.text} className="ka-help-note__line">
                  <RichText text={need.text} />
                  {target && <> <ArticleLink article={target} onOpen={onOpen} /></>}
                </span>
              );
            })}
          </div>
        </div>
      )}
      {article.steps && (
        <ol className="ka-help-steps">
          {article.steps.map((step, index) => (
            <li key={step.text}>
              <span className="ka-help-steps__n" aria-hidden="true">{index + 1}</span>
              <div>
                <span><RichText text={step.text} /></span>
                {step.image && <StepImage image={step.image} />}
              </div>
            </li>
          ))}
        </ol>
      )}
      {article.result && (
        <div className="ka-help-note" data-tone="success">
          <HelpIcon name="check" />
          <div><strong>ผลลัพธ์</strong><span><RichText text={article.result} /></span></div>
        </div>
      )}
      {full && article.fields && (
        <section>
          <h2 className="ka-help-h2">ช่องที่ต้องกรอก</h2>
          <table className="ka-help-table">
            <thead><tr><th scope="col">ช่อง</th><th scope="col">การกรอก</th><th scope="col">รายละเอียด</th></tr></thead>
            <tbody>
              {article.fields.map((field) => (
                <tr key={field.name}><th scope="row">{field.name}</th><td>{field.need}</td><td>{field.detail}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {article.problems && (
        <section>
          <h2 className="ka-help-h2">ถ้าติดปัญหา</h2>
          <dl className="ka-help-problems">
            {article.problems.map((problem) => (
              <div key={problem.message}><dt>“{problem.message}”</dt><dd>{problem.fix}</dd></div>
            ))}
          </dl>
        </section>
      )}
      {next && (
        <p className="ka-help-next"><span>ขั้นต่อไป</span><ArticleLink article={next} onOpen={onOpen} /></p>
      )}
    </div>
  );
}
