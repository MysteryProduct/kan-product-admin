'use client';

import { useEffect, useRef, useState } from 'react';
import AuthenticatorKey from '@/components/second-factor/AuthenticatorKey';
import CodeField, { codeProblem, type CodeKind, type FormError } from '@/components/second-factor/CodeField';
import RecoveryCodes from '@/components/second-factor/RecoveryCodes';
import type { AuthenticatorSetup } from '@/types/auth';

interface CodeStepProps {
  error: FormError | null;
  pending: boolean;
  onError: (error: FormError | null) => void;
  onSubmit: (code: string) => void;
  onBack: () => void;
}

function StepButtons({ pending, onBack, children }: { pending: boolean; onBack: () => void; children?: React.ReactNode }) {
  return (
    <>
      <button type="submit" disabled={pending} aria-busy={pending} className="ka-btn ka-btn--primary w-full">
        ยืนยัน
      </button>
      <div>
        {children}
        <button type="button" disabled={pending} onClick={onBack} className="ka-btn ka-btn--ghost w-full">
          กลับไปหน้าเข้าสู่ระบบ
        </button>
      </div>
    </>
  );
}

/** A: the employee already has an app; a recovery code stands in for it. */
export function VerifyStep({ error, pending, onError, onSubmit, onBack }: CodeStepProps) {
  const [kind, setKind] = useState<CodeKind>('app');
  const [code, setCode] = useState('');

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const problem = codeProblem(kind, code);
    if (problem) onError({ text: problem });
    else onSubmit(code);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <CodeField
        // A new field for the other kind of code, so the focus lands in it.
        key={kind}
        kind={kind}
        label={kind === 'app' ? 'รหัส 6 หลักจากแอป' : 'รหัสสำรอง'}
        value={code}
        onChange={setCode}
        error={error}
        pending={pending}
        autoFocus
      />
      <StepButtons pending={pending} onBack={onBack}>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            setKind(kind === 'app' ? 'recovery' : 'app');
            setCode('');
            onError(null);
          }}
          className="ka-btn ka-btn--ghost w-full"
        >
          {kind === 'app' ? 'ใช้รหัสสำรอง' : 'ใช้รหัสจากแอป'}
        </button>
      </StepButtons>
    </form>
  );
}

/** B: the first sign-in sets the app up. */
export function EnrollStep({ setup, error, pending, onError, onSubmit, onBack }: CodeStepProps & { setup: AuthenticatorSetup }) {
  const [code, setCode] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);

  // The password field that held the focus is gone, and scanning comes before typing.
  useEffect(() => heading.current?.focus(), []);

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const problem = codeProblem('app', code);
    if (problem) onError({ text: problem });
    else onSubmit(code);
  };

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <div>
        <h2 ref={heading} tabIndex={-1} className="ka-2fa__step">1. สแกนด้วยแอปยืนยันตัวตน</h2>
        <p className="ka-help">เช่น Google Authenticator</p>
      </div>
      <AuthenticatorKey setup={setup} />
      <CodeField
        kind="app"
        label="2. กรอกรหัส 6 หลักจากแอป"
        labelClassName="ka-2fa__step"
        value={code}
        onChange={setCode}
        error={error}
        pending={pending}
      />
      <StepButtons pending={pending} onBack={onBack} />
    </form>
  );
}

/** C: the session waits here until the codes are kept. */
export function RecoveryStep({ codes, username, onEnter }: { codes: string[]; username: string; onEnter: () => void }) {
  const [kept, setKept] = useState(false);
  const intro = useRef<HTMLParagraphElement>(null);

  // The field that held the focus is gone.
  useEffect(() => intro.current?.focus(), []);

  return (
    <div className="space-y-4">
      <p ref={intro} tabIndex={-1} className="ka-2fa__intro">
        <span>ใช้แทนแอปเมื่อโทรศัพท์หาย ใช้ได้รหัสละครั้ง</span>
        <span>รหัสชุดนี้จะไม่แสดงอีก</span>
      </p>
      <RecoveryCodes codes={codes} username={username} />
      <label className="ka-2fa__kept">
        <input type="checkbox" className="ka-check" checked={kept} onChange={(event) => setKept(event.target.checked)} />
        เก็บรหัสแล้ว
      </label>
      <button type="button" disabled={!kept} onClick={onEnter} className="ka-btn ka-btn--primary w-full">
        เข้าสู่ระบบ
      </button>
    </div>
  );
}
