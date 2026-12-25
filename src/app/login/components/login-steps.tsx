'use client';

import { useState, type FormEvent } from 'react';
import AuthenticatorKey from '@/components/second-factor/AuthenticatorKey';
import CodeField, { codeProblem, type CodeKind, type FormError } from '@/components/second-factor/CodeField';
import PasskeyIcon from '@/components/second-factor/PasskeyIcon';
import RecoveryCodes from '@/components/second-factor/RecoveryCodes';
import type { AuthenticatorSetup } from '@/types/auth';

interface CodeStepProps {
  error: FormError | null;
  pending: boolean;
  onError: (error: FormError | null) => void;
  onSubmit: (code: string) => void;
  onBack: () => void;
}

interface PasskeyStepProps {
  error: FormError | null;
  /** The device's own window is open. Nothing has been sent, so there is still a way out. */
  asking: boolean;
  pending: boolean;
  onAsk: () => void;
  onRecovery: () => void;
  onBack: () => void;
}

/** The device proves who is there. Its window opens by itself; the button is for the next try. */
export function PasskeyStep({ error, asking, pending, onAsk, onRecovery, onBack }: PasskeyStepProps) {
  const sending = pending && !asking;
  return (
    <div className="ka-login__form">
      {error && (
        <p role="alert" className={`ka-banner ${error.warning ? 'ka-banner--warning' : 'ka-banner--danger'}`}>{error.text}</p>
      )}
      {/* Never disabled, which would drop the focus; a second press is ignored. */}
      <button type="button" autoFocus aria-busy={pending} onClick={onAsk} className="ka-btn ka-btn--primary">
        <PasskeyIcon />
        ยืนยันด้วย passkey
      </button>
      <div className="ka-login__links">
        <button type="button" disabled={sending} onClick={onRecovery} className="ka-btn ka-btn--ghost">
          ใช้รหัสสำรอง
        </button>
        <button type="button" disabled={sending} onClick={onBack} className="ka-btn ka-btn--ghost">
          กลับ
        </button>
      </div>
    </div>
  );
}

/**
 * One code and one button: with `recovery`, a code kept on paper may stand in for the app. With
 * `passkey` it stands in for the passkey, and the app's codes do not count.
 */
export function CodeStep({
  error,
  pending,
  onError,
  onSubmit,
  onBack,
  backLabel,
  recovery = false,
  passkey,
}: CodeStepProps & {
  backLabel: string;
  recovery?: boolean;
  /** `onUse` is missing where the browser has no passkeys. */
  passkey?: { onUse?: () => void };
}) {
  const [kind, setKind] = useState<CodeKind>(passkey ? 'recovery' : 'app');
  const [code, setCode] = useState('');

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const problem = codeProblem(kind, code);
    if (problem) onError({ text: problem });
    else onSubmit(code);
  };

  return (
    <form onSubmit={submit} noValidate className="ka-login__form">
      {passkey && !passkey.onUse && (
        <p className="ka-banner ka-banner--warning">เบราว์เซอร์นี้ใช้ passkey ไม่ได้ ใช้รหัสสำรองแทน</p>
      )}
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
        {passkey?.onUse && (
          <button type="button" disabled={pending} onClick={passkey.onUse} className="ka-btn ka-btn--ghost">
            ใช้ passkey
          </button>
        )}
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
