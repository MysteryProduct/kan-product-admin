'use client';

import CopyButton from '@/components/second-factor/CopyButton';

/** The ten codes, shown this once: the server keeps only their hashes. */
export default function RecoveryCodes({ codes, username }: { codes: string[]; username: string }) {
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
    <div className="ka-2fa__recovery">
      <ul className="ka-2fa__codes" aria-label="รหัสสำรอง" translate="no">
        {codes.map((code) => (
          <li key={code}>{code}</li>
        ))}
      </ul>
      <div className="ka-2fa__acts">
        <button type="button" className="ka-btn" onClick={download}>
          ดาวน์โหลด
        </button>
        <CopyButton text={codes.join('\n')} label="คัดลอก" />
      </div>
    </div>
  );
}
