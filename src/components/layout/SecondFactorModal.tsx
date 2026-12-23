'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import axios from 'axios';
import LoadErrorBanner, { loadErrorText } from '@/components/LoadErrorBanner';
import Modal from '@/components/Modal';
import AuthenticatorKey from '@/components/second-factor/AuthenticatorKey';
import CodeField, { codeProblem, type CodeKind, type FormError } from '@/components/second-factor/CodeField';
import RecoveryCodes from '@/components/second-factor/RecoveryCodes';
import { useAuth } from '@/contexts/AuthContext';
import { formatThaiDate } from '@/lib/date-format';
import AuthModel from '@/models/auth-model';
import type { AuthenticatorSetup, OwnerProof, SecondFactorStatus } from '@/types/auth';

type Task = 'change' | 'renew' | 'clear';
type View =
  | { name: 'overview' }
  | { name: 'identify'; task: Task }
  | { name: 'scan'; setup: AuthenticatorSetup }
  | { name: 'enter'; setup: AuthenticatorSetup }
  | { name: 'codes'; codes: string[] };

const TASKS: Record<Task, { title: string; description?: string; submit: string }> = {
  change: { title: 'เปลี่ยนเครื่อง', submit: 'ถัดไป' },
  renew: { title: 'สร้างรหัสสำรองใหม่', description: 'รหัสชุดเดิมจะใช้ไม่ได้', submit: 'สร้างชุดใหม่' },
  clear: { title: 'ล้างการตั้งค่า', description: 'ทุกเครื่องจะออกจากระบบ', submit: 'ล้างและออกจากระบบ' },
};
/** From here down the count is drawn as a warning. */
const FEW_CODES = 2;
const FORM = 'second-factor-form';

const authModel = new AuthModel();
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ กรุณาลองใหม่');

/**
 * Takes the focus when a view replaces the one that held it. Not for the first view: the Modal
 * places that focus itself, once it has noted which button opened it.
 */
function ViewBody({ replaces, children }: { replaces: boolean; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (replaces && !body.current?.contains(document.activeElement)) body.current?.focus();
  }, [replaces]);
  return <div ref={body} tabIndex={-1} className="ka-2fa__dialog">{children}</div>;
}

interface SecondFactorModalProps {
  onClose: () => void;
  onChanged: () => void;
  /** Every session has ended, this one included. */
  onCleared: () => void;
}

/** The employee's own second step. Mounted only while open, so no code outlives the dialog. */
export default function SecondFactorModal({ onClose, onChanged, onCleared }: SecondFactorModalProps) {
  const { user, confirmAuthenticatorChange } = useAuth();
  const [view, setView] = useState<View>({ name: 'overview' });
  const [moved, setMoved] = useState(false);
  const [status, setStatus] = useState<SecondFactorStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [kind, setKind] = useState<CodeKind>('app');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<FormError | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const passwordInput = useRef<HTMLInputElement>(null);

  const load = useCallback(
    () =>
      authModel
        .getSecondFactor()
        .then((loaded) => {
          setStatus(loaded);
          setLoadError(null);
        })
        .catch((error) => setLoadError(loadErrorText('ข้อมูล', error))),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);

  const show = (next: View, error: string | null = null) => {
    setView(next);
    setMoved(true);
    setPassword('');
    setPasswordError(null);
    setKind('app');
    setCode('');
    setCodeError(null);
    setFormError(error);
  };

  const toOverview = () => {
    show({ name: 'overview' });
    // A recovery code may have been spent on the way.
    void load();
  };

  /** One request at a time. */
  const run = async (action: () => Promise<void>, onError: (error: unknown) => void) => {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    try {
      await action();
    } catch (error) {
      onError(error);
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const identify = (task: Task) => {
    const problem = codeProblem(kind, code);
    setFormError(null);
    setPasswordError(password ? null : 'กรุณากรอกรหัสผ่าน');
    setCodeError(problem ? { text: problem } : null);
    if (!password) {
      // After the code field has taken the focus for its own error: the first wrong field comes first.
      requestAnimationFrame(() => passwordInput.current?.focus());
      return;
    }
    if (problem) return;
    const proof: OwnerProof = { password, code };
    void run(
      async () => {
        if (task === 'change') show({ name: 'scan', setup: await authModel.startAuthenticatorChange(proof) });
        else if (task === 'renew') show({ name: 'codes', codes: await authModel.renewRecoveryCodes(proof) });
        else {
          await authModel.clearSecondFactor(proof);
          onCleared();
        }
      },
      (error) => {
        setFormError(messageOf(error));
        passwordInput.current?.focus();
      },
    );
  };

  const confirmChange = () => {
    const problem = codeProblem('app', code);
    setCodeError(problem ? { text: problem } : null);
    if (problem) return;
    void run(
      async () => {
        await confirmAuthenticatorChange(code);
        onChanged();
      },
      (error) => {
        // The new key ran out before its first code: prove who is there again for another one.
        if (axios.isAxiosError(error) && error.response?.status === 409) {
          show({ name: 'identify', task: 'change' }, messageOf(error));
        } else setCodeError({ text: messageOf(error) });
      },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (view.name === 'identify') identify(view.task);
    else if (view.name === 'enter') confirmChange();
  };

  const cancel = (label: string, onClick: () => void) => (
    <button type="button" disabled={pending} onClick={onClick} className="ka-btn min-h-11">
      {label}
    </button>
  );
  const row = (title: string, detail: string, label: string, task: Task, low = false) => (
    <div className="ka-2fa__row">
      <div>
        <strong>{title}</strong>
        <p data-low={low ? '' : undefined}>{detail}</p>
      </div>
      <button
        type="button"
        onClick={() => show({ name: 'identify', task })}
        className={`ka-btn min-h-11 ${task === 'clear' ? 'ka-btn--danger' : ''}`}
      >
        {label}
      </button>
    </div>
  );

  const draw = (): { title: string; description?: string; size: 'compact' | 'standard'; body: ReactNode; footer?: ReactNode } => {
    if (view.name === 'overview') {
      return {
        title: 'ยืนยันตัวตนสองขั้น',
        size: 'standard',
        body: (
          <>
            <LoadErrorBanner message={loadError} onRetry={() => void load()} />
            {!status && !loadError && <p role="status" className="text-[var(--ink-muted)]">กำลังโหลด…</p>}
            {status && (
              <div className="ka-2fa__rows">
                {row('แอปยืนยันตัวตน', `ใช้มาตั้งแต่ ${formatThaiDate(status.enabled_at)}`, 'เปลี่ยนเครื่อง', 'change')}
                {row('รหัสสำรอง', `เหลือ ${status.recovery_codes_left} รหัส`, 'สร้างชุดใหม่', 'renew', status.recovery_codes_left <= FEW_CODES)}
                {row('ล้างการตั้งค่า', 'ตั้งใหม่เมื่อเข้าสู่ระบบครั้งหน้า', 'ล้าง', 'clear')}
              </div>
            )}
          </>
        ),
      };
    }
    if (view.name === 'identify') {
      const { submit: submitLabel, ...text } = TASKS[view.task];
      return {
        ...text,
        size: 'compact',
        footer: (
          <>
            {cancel('ยกเลิก', toOverview)}
            <button type="submit" form={FORM} disabled={pending} aria-busy={pending} className={`ka-btn min-h-11 ${view.task === 'clear' ? 'ka-btn--danger' : 'ka-btn--primary'}`}>
              {submitLabel}
            </button>
          </>
        ),
        body: (
          <form id={FORM} onSubmit={submit} noValidate className="ka-2fa__dialog">
            <div className="ka-field" data-invalid={passwordError ? '' : undefined}>
              <label htmlFor="second_factor_password" className="ka-label">รหัสผ่าน</label>
              <input
                ref={passwordInput}
                id="second_factor_password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                readOnly={pending}
                autoFocus
                className="ka-input"
                aria-invalid={passwordError ? true : undefined}
                aria-describedby={passwordError ? 'second_factor_password_error' : undefined}
              />
              {passwordError && <p id="second_factor_password_error" role="alert" className="ka-error">{passwordError}</p>}
            </div>
            <CodeField
              kind={kind}
              value={code}
              onChange={setCode}
              error={codeError}
              pending={pending}
              action={
                <button
                  type="button"
                  disabled={pending}
                  className="ka-2fa__switch"
                  onClick={() => {
                    setKind(kind === 'app' ? 'recovery' : 'app');
                    setCode('');
                    setCodeError(null);
                  }}
                >
                  {kind === 'app' ? 'ใช้รหัสสำรอง' : 'ใช้รหัสจากแอป'}
                </button>
              }
            />
            {formError && <p role="alert" className="ka-banner ka-banner--danger">{formError}</p>}
          </form>
        ),
      };
    }
    if (view.name === 'scan') {
      return {
        title: 'สแกนด้วยเครื่องใหม่',
        size: 'compact',
        body: <AuthenticatorKey setup={view.setup} />,
        footer: (
          <>
            {cancel('ยกเลิก', toOverview)}
            <button type="button" onClick={() => show({ ...view, name: 'enter' })} className="ka-btn ka-btn--primary min-h-11">
              ถัดไป
            </button>
          </>
        ),
      };
    }
    if (view.name === 'enter') {
      return {
        title: 'กรอกรหัสจากเครื่องใหม่',
        description: 'ยืนยันแล้ว เครื่องเดิมจะใช้ไม่ได้',
        size: 'compact',
        body: (
          <form id={FORM} onSubmit={submit} noValidate>
            <CodeField kind="app" value={code} onChange={setCode} error={codeError} pending={pending} autoFocus />
          </form>
        ),
        footer: (
          <>
            {cancel('กลับ', () => show({ ...view, name: 'scan' }))}
            <button type="submit" form={FORM} disabled={pending} aria-busy={pending} className="ka-btn ka-btn--primary min-h-11">
              ยืนยัน
            </button>
          </>
        ),
      };
    }
    return {
      title: 'เก็บรหัสสำรองชุดใหม่',
      description: 'รหัสชุดเดิมใช้ไม่ได้แล้ว และชุดนี้จะไม่แสดงอีก',
      size: 'standard',
      body: (
        <>
          <RecoveryCodes
            codes={view.codes}
            username={user?.employee_username ?? ''}
            kept={kept}
            onKept={(next) => {
              setKept(next);
              setFormError(null);
            }}
          />
          {formError && <p role="alert" className="ka-error">{formError}</p>}
        </>
      ),
      footer: (
        <button type="button" disabled={!kept} onClick={onClose} className="ka-btn ka-btn--primary min-h-11">
          เสร็จ
        </button>
      ),
    };
  };

  const { body, ...shell } = draw();
  // A slip of the mouse must not lose codes that are shown once, or a half-done change.
  const slipCloses = view.name === 'overview';
  return (
    <Modal
      isOpen
      onClose={() => {
        if (pending) return;
        if (view.name === 'codes' && !kept) setFormError('เก็บรหัสก่อน แล้วเลือก "เก็บรหัสไว้แล้ว"');
        else onClose();
      }}
      closeOnBackdrop={slipCloses}
      closeOnEscape={view.name !== 'codes' && !pending}
      {...shell}
    >
      <ViewBody key={view.name} replaces={moved}>{body}</ViewBody>
    </Modal>
  );
}
