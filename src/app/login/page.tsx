'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import axios from 'axios';
import { useAuth } from '@/contexts/AuthContext';
import AuthModel from '@/models/auth-model';
import type { FormError } from '@/components/second-factor/CodeField';
import type { AuthenticatorSetup, AuthResponse } from '@/types/auth';
import { EnrollStep, RecoveryStep, VerifyStep } from './components/login-steps';

type Step =
  | { name: 'password' }
  | { name: 'verify'; stepToken: string }
  | { name: 'enroll'; stepToken: string; setup: AuthenticatorSetup }
  | { name: 'recovery'; session: AuthResponse; codes: string[] };

const TITLES: Record<Step['name'], string> = {
  password: 'เข้าสู่ระบบ',
  verify: 'ยืนยันตัวตน',
  enroll: 'ตั้งค่ายืนยันตัวตน',
  recovery: 'เก็บรหัสสำรอง',
};

const authModel = new AuthModel();

/** The step token ran out, or another window finished the setup: only the password helps now. */
const mustStartAgain = (error: unknown) =>
  axios.isAxiosError(error) && [401, 409].includes(error.response?.status ?? 0);

export default function LoginPage() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<Step>({ name: 'password' });
  const [error, setError] = useState<FormError | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const { openSession } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (error && step.name === 'password') passwordInput.current?.focus();
  }, [error, step.name]);

  /** One request at a time; a refusal shows in the step that sent it. */
  const run = async (action: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      await action();
    } catch (failure) {
      if (step.name !== 'password' && mustStartAgain(failure)) setStep({ name: 'password' });
      setError({ text: failure instanceof Error ? failure.message : 'เข้าสู่ระบบไม่สำเร็จ' });
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const enter = (session: AuthResponse) => {
    openSession(session);
    router.push('/');
  };

  const submitPassword = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { next_step, step_token: stepToken } = await authModel.getLogin({ username, password });
      const setup = next_step === 'enroll' ? await authModel.startEnrollment(stepToken) : null;
      setPassword('');
      setStep(setup ? { name: 'enroll', stepToken, setup } : { name: 'verify', stepToken });
    });
  };

  const back = () => {
    setError(null);
    setStep({ name: 'password' });
  };

  const codeStep = { error, pending, onError: setError, onBack: back };

  return (
    <main className="min-h-screen bg-[var(--bg-page)] p-4 sm:p-6">
      <div className="mx-auto flex min-h-[calc(100vh-2rem)] max-w-md items-center sm:min-h-[calc(100vh-3rem)]">
        <section className="surface w-full rounded-2xl p-6 sm:p-8" aria-labelledby="login-title">
          <div className="mb-6 flex items-center gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[var(--brand)] text-[var(--on-brand)]" aria-hidden="true">
              <svg className="h-7 w-7" fill="currentColor" viewBox="0 0 20 20">
                <path d="M11 17a1 1 0 001.447.894l4-2A1 1 0 0017 15V9.236a1 1 0 00-1.447-.894l-4 2a1 1 0 00-.553.894V17zM15.211 6.276a1 1 0 000-1.788l-4.764-2.382a1 1 0 00-.894 0L4.789 4.488a1 1 0 000 1.788l4.764 2.382a1 1 0 00.894 0l4.764-2.382zM4.447 8.342A1 1 0 003 9.236V15a1 1 0 00.553.894l4 2A1 1 0 009 17v-5.764a1 1 0 00-.553-.894l-4-2z" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-[var(--brand-ink)]">Kan Product Admin</p>
              <h1 id="login-title" className="text-2xl font-semibold text-[var(--ink)]">{TITLES[step.name]}</h1>
            </div>
          </div>

          {step.name === 'password' && (
            <form onSubmit={submitPassword} className="space-y-4">
              <p className="text-sm text-[var(--ink-muted)]">กรอกบัญชีผู้ใช้ขององค์กรเพื่อจัดการข้อมูลสินค้า</p>
              {error && (
                <div id="login-error" role="alert" className="ka-banner ka-banner--danger">
                  <span className="whitespace-pre-line">{error.text}</span>
                </div>
              )}
              <div className="ka-field">
                <label htmlFor="username" className="ka-label">ชื่อผู้ใช้</label>
                <input id="username" name="username" autoComplete="username" aria-describedby={error ? 'login-error' : undefined} type="text" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="กรอกชื่อผู้ใช้" className="ka-input" readOnly={pending} required autoFocus={!username} />
              </div>
              <div className="ka-field">
                <label htmlFor="password" className="ka-label">รหัสผ่าน</label>
                <input ref={passwordInput} id="password" name="password" autoComplete="current-password" aria-describedby={error ? 'login-error' : undefined} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="กรอกรหัสผ่าน" className="ka-input" readOnly={pending} required autoFocus={!!username} />
              </div>
              <button type="submit" disabled={pending} aria-busy={pending} className="ka-btn ka-btn--primary w-full">
                เข้าสู่ระบบ
              </button>
            </form>
          )}

          {step.name === 'verify' && (
            <VerifyStep
              {...codeStep}
              onSubmit={(code) => void run(async () => enter(await authModel.verifySecondStep(step.stepToken, code)))}
            />
          )}

          {step.name === 'enroll' && (
            <EnrollStep
              {...codeStep}
              setup={step.setup}
              onSubmit={(code) =>
                void run(async () => {
                  const session = await authModel.confirmEnrollment(step.stepToken, code);
                  setStep({ name: 'recovery', session, codes: session.recovery_codes ?? [] });
                })
              }
            />
          )}

          {step.name === 'recovery' && (
            <RecoveryStep codes={step.codes} username={username} onEnter={() => enter(step.session)} />
          )}
        </section>
      </div>
    </main>
  );
}
