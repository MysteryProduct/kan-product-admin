'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import axios from 'axios';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/contexts/AuthContext';
import { publicEmployee, session as pageSession, storeEmployee } from '@/lib/auth-storage';
import AuthModel from '@/models/auth-model';
import type { FormError } from '@/components/second-factor/CodeField';
import type { AuthenticatorSetup, AuthResponse } from '@/types/auth';
import type { UserType } from '@/types/user';
import { CodeStep, RecoveryStep, ScanStep } from './login-steps';

type Step =
  | { name: 'password' }
  | { name: 'verify'; stepToken: string }
  | { name: 'scan' | 'enter'; stepToken: string; setup: AuthenticatorSetup }
  | { name: 'recovery'; session: AuthResponse; codes: string[] };

const TITLES: Record<Step['name'], string> = {
  password: 'เข้าสู่ระบบ',
  verify: 'ยืนยันตัวตน',
  scan: 'สแกนด้วยแอปยืนยันตัวตน',
  enter: 'กรอกรหัสจากแอป',
  recovery: 'เก็บรหัสสำรอง',
};
const LEADS: Partial<Record<Step['name'], string[]>> = {
  scan: ['เช่น Google Authenticator'],
  enter: ['รหัสเปลี่ยนทุก 30 วินาที'],
  recovery: ['ใช้แทนแอปเมื่อโทรศัพท์หาย รหัสละครั้ง', 'รหัสชุดนี้จะไม่แสดงอีก'],
};
/** Only the first sign-in counts its steps; every later one is a single code. */
const SETUP_STEPS: Step['name'][] = ['scan', 'enter', 'recovery'];

const authModel = new AuthModel();

/** The step token ran out, or another window finished the setup: only the password helps now. */
const mustStartAgain = (error: unknown) =>
  axios.isAxiosError(error) && [401, 409].includes(error.response?.status ?? 0);

interface SignInCardProps {
  /** Signing in again over a page this employee left open: only they can (TASK-0467). */
  returning?: UserType;
  /** The session is open. */
  onEntered?: () => void;
  onLeave?: () => Promise<void>;
}

/** Password, then the second step: the login page, and the cover over a page whose session ran out. */
export default function SignInCard({ returning, onEntered, onLeave }: SignInCardProps) {
  const [username, setUsername] = useState(returning?.employee_username ?? '');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<Step>({ name: 'password' });
  const [error, setError] = useState<FormError | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const entered = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const { openSession } = useAuth();
  const toast = useToast();

  useEffect(() => {
    if (error && step.name === 'password') passwordInput.current?.focus();
  }, [error, step.name]);

  // From here the cookie may already be set, but the codes to keep are still to come.
  useEffect(() => {
    pageSession.signingIn = step.name !== 'password';
    return () => {
      pageSession.signingIn = false;
    };
  }, [step.name]);

  // The field that held the focus is gone, and this step starts with reading.
  useEffect(() => {
    if (step.name === 'recovery') heading.current?.focus();
  }, [step.name]);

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
      // Signed in: the form stays on screen until the next page draws, and must not send again.
      if (!entered.current) {
        busy.current = false;
        setPending(false);
      }
    }
  };

  const enter = (session: AuthResponse) => {
    if (entered.current) return;
    openSession(session);
    entered.current = true;
    if (session.recovery_codes_left !== undefined) {
      toast({ message: `เหลือรหัสสำรอง ${session.recovery_codes_left} รหัส`, tone: 'info' });
    }
    onEntered?.();
  };

  const submitPassword = (event: React.FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { next_step, step_token: stepToken } = await authModel.getLogin({ username, password });
      const setup = next_step === 'enroll' ? await authModel.startEnrollment(stepToken) : null;
      setPassword('');
      setStep(setup ? { name: 'scan', stepToken, setup } : { name: 'verify', stepToken });
    });
  };

  const back = () => {
    setError(null);
    setStep({ name: 'password' });
  };

  const fullName =
    [returning?.employee_firstname, returning?.employee_lastname].filter(Boolean).join(' ') || username;
  const setupStep = SETUP_STEPS.indexOf(step.name) + 1;
  const codeStep = { error, pending, onError: setError };
  const logo = (
    <span className="ka-logo-plate">
      <Image src="/kan-product-mark.png" alt="" width={64} height={64} priority />
    </span>
  );

  return (
    <section className="ka-login__card" aria-labelledby="login-title">
      {setupStep > 0 ? (
        <div className="ka-login__progress">
          {logo}
          <div className="ka-login__bars" aria-hidden="true">
            {SETUP_STEPS.map((name, index) => (
              <i key={name} data-on={index < setupStep ? '' : undefined} />
            ))}
          </div>
          <span>ขั้น {setupStep} จาก {SETUP_STEPS.length}</span>
        </div>
      ) : (
        <div className="ka-login__brand">
          {logo}
        </div>
      )}
      <h1 id="login-title" ref={heading} tabIndex={-1}>{returning && step.name === 'password' ? 'หมดเวลาใช้งาน' : TITLES[step.name]}</h1>
      {returning && step.name === 'password' && (
        <p id="login-lead" className="ka-login__lead">งานที่ค้างไว้ยังอยู่ เข้าสู่ระบบเพื่อทำต่อ</p>
      )}
      {LEADS[step.name] && (
        <p className="ka-login__lead">
          {LEADS[step.name]?.map((line) => <span key={line} className="block">{line}</span>)}
        </p>
      )}

      {step.name === 'password' && (
        <form onSubmit={submitPassword} className="ka-login__form">
          {error && (
            <div id="login-error" role="alert" className="ka-banner ka-banner--danger">
              <span className="whitespace-pre-line">{error.text}</span>
            </div>
          )}
          {returning ? (
            <div className="ka-login__who">
              <span aria-hidden="true">{fullName.charAt(0).toUpperCase()}</span>
              <p>
                <b>{fullName}</b>
                {fullName !== username && <small>{username}</small>}
              </p>
              {/* For password managers: whose password this is. */}
              <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
            </div>
          ) : (
            <div className="ka-field">
              <label htmlFor="login-username" className="ka-label">ชื่อผู้ใช้</label>
              <input id="login-username" name="username" autoComplete="username" aria-describedby={error ? 'login-error' : undefined} type="text" value={username} onChange={(event) => setUsername(event.target.value)} className="ka-input" readOnly={pending} required autoFocus={!username} />
            </div>
          )}
          <div className="ka-field">
            <label htmlFor="login-password" className="ka-label">รหัสผ่าน</label>
            <input ref={passwordInput} id="login-password" name="password" autoComplete="current-password" aria-describedby={error ? 'login-error' : undefined} type="password" value={password} onChange={(event) => setPassword(event.target.value)} className="ka-input" readOnly={pending} required autoFocus={!returning && !!username} />
          </div>
          <button type="submit" disabled={pending} aria-busy={pending} className="ka-btn ka-btn--primary">
            เข้าสู่ระบบ
          </button>
          {onLeave && (
            <div className="ka-login__links">
              <button type="button" disabled={pending} onClick={() => void run(onLeave)} className="ka-btn ka-btn--ghost">
                ออกจากระบบ (งานที่ค้างจะหาย)
              </button>
            </div>
          )}
        </form>
      )}

      {step.name === 'verify' && (
        <CodeStep
          {...codeStep}
          recovery
          backLabel="กลับ"
          onBack={back}
          onSubmit={(code) => void run(async () => enter(await authModel.verifySecondStep(step.stepToken, code)))}
        />
      )}

      {step.name === 'scan' && (
        <ScanStep setup={step.setup} onNext={() => setStep({ ...step, name: 'enter' })} onBack={back} />
      )}

      {step.name === 'enter' && (
        <CodeStep
          {...codeStep}
          backLabel="กลับไปสแกน QR"
          onBack={() => {
            setError(null);
            setStep({ ...step, name: 'scan' });
          }}
          onSubmit={(code) =>
            void run(async () => {
              const session = await authModel.confirmEnrollment(step.stepToken, code);
              // The cookie is theirs from here, while the codes are still being kept: pages other tabs
              // left open for someone else must know at once.
              const employee = publicEmployee(session.data);
              if (employee) storeEmployee(employee);
              setStep({ name: 'recovery', session, codes: session.recovery_codes ?? [] });
            })
          }
        />
      )}

      {step.name === 'recovery' && (
        <RecoveryStep codes={step.codes} username={username} onEnter={() => enter(step.session)} />
      )}
    </section>
  );
}
