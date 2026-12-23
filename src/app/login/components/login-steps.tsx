'use client';

import { useState, type FormEvent } from 'react';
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

/** One code and one button: with `recovery`, a code kept on paper may stand in for the app. */
export function CodeStep({
  error,
  pending,
  onError,
  onSubmit,
  onBack,
  backLabel,
  recovery = false,
}: CodeStepProps & { backLabel: string; recovery?: boolean }) {
  const [kind, setKind] = useState<CodeKind>('app');
  const [code, setCode] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = codeProblem(kind, code);
    if (problem) onError({ text: problem });
    else onSubmit(code);
  };

  return (
    <form onSubmit={submit} noValidate className="ka-login__form">
      <CodeField
        // A new field for the other kind of code, so the focus lands in it.
        key={kind}
        kind={kind}
        value={code}
        onChange={setCode}
        error={error}
        pending={pending}
        autoFocus
      />
      <button type="submit" disabled={pending} aria-busy={pending} className="ka-btn ka-btn--primary">
        ยืนยัน
      </button>
      <div className="ka-login__links">
        {recovery && (
          <button
            type="button"
            disabled={pending}
            onClick={() => {
              setKind(kind === 'app' ? 'recovery' : 'app');
              setCode('');
              onError(null);
            }}
            className="ka-btn ka-btn--ghost"
          >
            {kind === 'app' ? 'ใช้รหัสสำรอง' : 'ใช้รหัสจากแอป'}
          </button>
        )}
        <button type="button" disabled={pending} onClick={onBack} className="ka-btn ka-btn--ghost">
          {backLabel}
        </button>
      </div>
    </form>
  );
}

/** The first sign-in sets the app up. */
export function ScanStep({ setup, onNext, onBack }: { setup: AuthenticatorSetup; onNext: () => void; onBack: () => void }) {
  return (
    <div className="ka-login__form">
      {/* A phone cannot scan its own screen. */}
      <a href={setup.otpauth_uri} className="ka-btn ka-login__open-app">
        เปิดแอปในเครื่องนี้
      </a>
      <AuthenticatorKey setup={setup} />
      <button type="button" onClick={onNext} className="ka-btn ka-btn--primary">
        ถัดไป
      </button>
      <div className="ka-login__links">
        <button type="button" onClick={onBack} className="ka-btn ka-btn--ghost">
          กลับไปหน้าเข้าสู่ระบบ
        </button>
      </div>
    </div>
  );
}

/** The session waits here until the codes are kept. */
export function RecoveryStep({ codes, username, onEnter }: { codes: string[]; username: string; onEnter: () => void }) {
  const [kept, setKept] = useState(false);
  return (
    <div className="ka-login__form">
      <RecoveryCodes codes={codes} username={username} kept={kept} onKept={setKept} />
      <button type="button" disabled={!kept} onClick={onEnter} className="ka-btn ka-btn--primary">
        เข้าสู่ระบบ
      </button>
    </div>
  );
}
