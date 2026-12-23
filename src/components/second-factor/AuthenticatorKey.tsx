'use client';

import { useMemo } from 'react';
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
  const groups = setup.secret.match(/.{1,4}/g) ?? [];

  return (
    <div className="ka-2fa__setup">
      <svg
        className="ka-2fa__qr"
        viewBox={`0 0 ${qr.size} ${qr.size}`}
        shapeRendering="crispEdges"
        role="img"
        aria-label="QR สำหรับสแกนด้วยแอปยืนยันตัวตน"
      >
        <path d={qr.path} fill="currentColor" />
      </svg>
      <div className="ka-2fa__key">
        <p className="ka-help">สแกนไม่ได้ ให้กรอกคีย์นี้ในแอป</p>
        <p className="ka-2fa__secret" translate="no">
          {groups.map((group, index) => (
            <span key={index}>{group}</span>
          ))}
        </p>
        <CopyButton text={setup.secret} label="คัดลอกคีย์" />
      </div>
    </div>
  );
}
