'use client';

import { useEffect, useMemo, useRef } from 'react';
import { encode } from 'uqr';
import CopyButton from '@/components/second-factor/CopyButton';
import type { AuthenticatorSetup } from '@/types/auth';

/** The QR code is drawn here, in the browser: the key goes to no other service. */
export default function AuthenticatorKey({ setup }: { setup: AuthenticatorSetup }) {
  const qr = useMemo(() => {
    // Four quiet modules on each side, as the QR standard asks.
    const { data, size } = encode(setup.otpauth_uri, { ecc: 'M', border: 4 });
    const path = data
      .flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : '')))
      .join('');
    return { path, size };
  }, [setup.otpauth_uri]);
  const code = useRef<SVGSVGElement>(null);
  // The field that held the focus is gone, and scanning is what comes next.
  useEffect(() => code.current?.focus(), []);
  const groups = setup.secret.match(/.{1,4}/g) ?? [];

  return (
    <>
      <svg
        ref={code}
        tabIndex={-1}
        className="ka-2fa__qr"
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label="QR สำหรับสแกนด้วยแอปยืนยันตัวตน"
      >
        <path d={qr.path} fill="currentColor" />
      </svg>
      <div className="ka-2fa__keybox">
        <p>สแกนไม่ได้ ใช้คีย์นี้แทน</p>
        <div className="ka-2fa__key">
          <code translate="no">
            {groups.map((group, index) => (
              <span key={index}>{group}</span>
            ))}
          </code>
          <CopyButton text={setup.secret} />
        </div>
      </div>
    </>
  );
}
