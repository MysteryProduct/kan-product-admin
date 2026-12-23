'use client';

import { useState } from 'react';

/** Copies `text` and says beside the button whether it worked. */
export default function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState('');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setResult('คัดลอกแล้ว');
    } catch {
      setResult('คัดลอกไม่ได้');
    }
  };

  return (
    <span className="ka-2fa__copy">
      <button type="button" className="ka-btn" onClick={() => void copy()}>
        {label}
      </button>
      <span role="status" className="ka-help">
        {result}
      </span>
    </span>
  );
}
