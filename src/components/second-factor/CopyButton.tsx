'use client';

import { useEffect, useState } from 'react';

const LABELS = { idle: 'คัดลอก', done: 'แล้ว', failed: 'คัดลอกไม่ได้' };

/** Copies `text`; the button itself says whether it worked, then offers the copy again. */
export default function CopyButton({ text }: { text: string }) {
  const [result, setResult] = useState<keyof typeof LABELS>('idle');

  useEffect(() => {
    if (result === 'idle') return;
    const timer = window.setTimeout(() => setResult('idle'), 3000);
    return () => window.clearTimeout(timer);
  }, [result]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('done');
    } catch {
      setResult('failed');
    }
  };

  return (
    <span className="relative shrink-0">
      <button type="button" className={`ka-btn ${result === 'done' ? 'ka-2fa__copied' : ''}`} onClick={() => void copy()}>
        <svg fill="none" stroke="currentColor" strokeWidth={result === 'done' ? 3 : 1.8} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
          <path d={result === 'done' ? 'M5 12.5l4.5 4.5L19 7.5' : 'M9 9h11v11H9zM5 15V5h10'} />
        </svg>
        {LABELS[result]}
      </button>
      <span role="status" className="sr-only">
        {result === 'done' ? 'คัดลอกแล้ว' : result === 'failed' ? LABELS.failed : ''}
      </span>
    </span>
  );
}
