'use client';

import CopyButton from '@/components/second-factor/CopyButton';

interface RecoveryCodesProps {
  codes: string[];
  username: string;
  /** Ticked by the employee; the caller lets them go on only then. */
  kept: boolean;
  onKept: (kept: boolean) => void;
}

/** The ten codes, shown this once: the server keeps only their hashes. */
export default function RecoveryCodes({ codes, username, kept, onKept }: RecoveryCodesProps) {
  const download = () => {
    const text = [`รหัสสำรองเข้า Kan Product Admin ของ ${username}`, 'แต่ละรหัสใช้ได้ครั้งเดียว', '', ...codes, ''].join('\r\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `kan-product-recovery-codes-${username}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <div className="ka-2fa__codes">
        <ol aria-label="รหัสสำรอง" translate="no">
          {codes.map((code) => (
            <li key={code}>{code}</li>
          ))}
        </ol>
        <div className="ka-2fa__acts">
          <button type="button" className="ka-btn" onClick={download}>
            <svg fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 4v11m0 0l-4-4m4 4l4-4M5 20h14" />
            </svg>
            ดาวน์โหลด
          </button>
          <CopyButton text={codes.join('\n')} />
        </div>
      </div>
      <label className="ka-2fa__kept">
        <input type="checkbox" className="ka-check" checked={kept} onChange={(event) => onKept(event.target.checked)} />
        เก็บรหัสไว้แล้ว
      </label>
    </>
  );
}
