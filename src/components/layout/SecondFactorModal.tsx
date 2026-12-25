'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import axios from 'axios';
import LoadErrorBanner, { loadErrorText } from '@/components/LoadErrorBanner';
import Modal from '@/components/Modal';
import AuthenticatorKey from '@/components/second-factor/AuthenticatorKey';
import CodeField, { codeProblem, type CodeKind, type FormError } from '@/components/second-factor/CodeField';
import PasskeyIcon from '@/components/second-factor/PasskeyIcon';
import RecoveryCodes from '@/components/second-factor/RecoveryCodes';
import { useAuth } from '@/contexts/AuthContext';
import { useAttempt } from '@/hooks/useAttempt';
import { formatThaiDate } from '@/lib/date-format';
import { canUsePasskeys, createPasskey, deviceName, NoPasskeyError, provePasskey } from '@/lib/passkey';
import AuthModel from '@/models/auth-model';
import type { AuthenticatorSetup, OwnerProof, Passkey, SecondFactorStatus } from '@/types/auth';

type NewPasskeyOptions = Awaited<ReturnType<AuthModel['startPasskey']>>;
type Task = 'change' | 'renew' | 'clear' | 'add' | 'remove';
type View =
  | { name: 'overview'; done?: string }
  | { name: 'identify'; task: Task; passkey?: Passkey }
  | { name: 'name'; options: NewPasskeyOptions }
  | { name: 'scan'; setup: AuthenticatorSetup }
  | { name: 'enter'; setup: AuthenticatorSetup }
  | { name: 'codes'; codes: string[] };

const TASKS: Record<Task, { title: string; description?: string; submit: string }> = {
  change: { title: 'เปลี่ยนเครื่อง', submit: 'ถัดไป' },
  renew: { title: 'สร้างรหัสสำรองใหม่', description: 'รหัสชุดเดิมจะใช้ไม่ได้', submit: 'สร้างชุดใหม่' },
  clear: { title: 'ล้างการตั้งค่า', description: 'ทุกเครื่องจะออกจากระบบ', submit: 'ล้างและออกจากระบบ' },
  add: { title: 'เพิ่ม passkey', submit: 'ถัดไป' },
  remove: { title: 'ลบ passkey', description: 'เครื่องอื่นจะออกจากระบบ', submit: 'ยืนยันและลบ' },
};
const DANGER: Task[] = ['clear', 'remove'];
/** From here down the count is drawn as a warning. */
const FEW_CODES = 2;
/** The API keeps no more. */
const NAME_LENGTH = 60;
const FORM = 'second-factor-form';

const authModel = new AuthModel();
const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'ทำรายการไม่สำเร็จ กรุณาลองใหม่');

const passkeyDetail = ({ last_used_at, synced }: Passkey) => (
  <>
    {last_used_at ? `ใช้ล่าสุด ${formatThaiDate(last_used_at)}` : 'ยังไม่เคยใช้'}
    {!synced && <span className="block">ใช้ได้เครื่องเดียว</span>}
  </>
);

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
  const { user, confirmAuthenticatorChange, removePasskey } = useAuth();
  const [view, setView] = useState<View>({ name: 'overview' });
  const [moved, setMoved] = useState(false);
  const [status, setStatus] = useState<SecondFactorStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [kind, setKind] = useState<CodeKind>('app');
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<FormError | null>(null);
  const [formError, setFormError] = useState<FormError | null>(null);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [kept, setKept] = useState(false);
  const { pending, asking, run, leave } = useAttempt();
  /** On its way to the API: nothing may close or change until the answer is here. */
  const sending = pending && !asking;
  const passwordInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const hasPasskey = !!status?.passkeys.length;
  // With a passkey the app's codes do not count (TASK-0488): the device or a recovery code.
  const firstKind: CodeKind = hasPasskey ? 'recovery' : 'app';
  const canUse = canUsePasskeys();
  const [byDevice, setByDevice] = useState(true);
  const usesDevice = hasPasskey && canUse && byDevice;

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
    setKind(firstKind);
    setByDevice(true);
    setCode('');
    setCodeError(null);
    setNameError(null);
    setFormError(error ? { text: error } : null);
  };

  const toOverview = (done?: string) => {
    leave();
    show({ name: 'overview', done });
    // A recovery code may have been spent on the way.
    void load();
  };

  const identify = ({ task, passkey }: { task: Task; passkey?: Passkey }) => {
    const problem = usesDevice ? null : codeProblem(kind, code);
    setFormError(null);
    setPasswordError(password ? null : 'กรุณากรอกรหัสผ่าน');
    setCodeError(problem ? { text: problem } : null);
    if (!password) {
      // After the code field has taken the focus for its own error: the first wrong field comes first.
      requestAnimationFrame(() => passwordInput.current?.focus());
      return;
    }
    if (problem) return;
    void run(
      async (ask) => {
        const proof: OwnerProof = usesDevice
          ? { password, passkey: await ask(() => authModel.askToConfirm(), provePasskey) }
          : { password, code };
        if (task === 'add') {
          const options = await authModel.startPasskey(proof);
          setName(deviceName(navigator));
          show({ name: 'name', options });
        } else if (task === 'remove' && passkey) {
          await removePasskey(passkey.passkey_id, proof);
          setStatus(null);
          toOverview('ลบ passkey แล้ว');
        } else if (task === 'change') show({ name: 'scan', setup: await authModel.startAuthenticatorChange(proof) });
        else if (task === 'renew') show({ name: 'codes', codes: await authModel.renewRecoveryCodes(proof) });
        else if (task === 'clear') {
          await authModel.clearSecondFactor(proof);
          onCleared();
        }
      },
      (error) => {
        const warning = error instanceof NoPasskeyError;
        setFormError({ text: messageOf(error), warning });
        // Only the device is missing: the button that opens it again keeps the focus.
        if (!warning) passwordInput.current?.focus();
      },
    );
  };

  const addPasskey = (options: NewPasskeyOptions) => {
    setFormError(null);
    setNameError(name.trim() ? null : 'กรุณาตั้งชื่อ');
    if (!name.trim()) return nameInput.current?.focus();
    void run(
      async (ask) => {
        const passkey = await ask(async () => options, createPasskey);
        setStatus(await authModel.addPasskey(name.trim(), passkey));
        show({ name: 'overview', done: 'เพิ่ม passkey แล้ว' });
      },
      (error) => {
        if (error instanceof NoPasskeyError) setFormError({ text: error.message, warning: true });
        // The API takes one answer per question, so another try starts with a new question.
        else {
          show({ name: 'identify', task: 'add' }, messageOf(error));
          void load();
        }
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
    if (view.name === 'identify') identify(view);
    else if (view.name === 'name') addPasskey(view.options);
    else if (view.name === 'enter') confirmChange();
  };

  const switchTo = (device: boolean) => {
    leave();
    setByDevice(device);
    setKind(firstKind);
    setCode('');
    setCodeError(null);
    setFormError(null);
    // The pressed button goes away with its row; the code field takes the focus itself.
    if (device) passwordInput.current?.focus();
  };

  const cancel = (label: string, onClick: () => void) => (
    <button type="button" disabled={sending} onClick={onClick} className="ka-btn min-h-11">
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
  const passkeyRows = ({ passkeys }: SecondFactorStatus) => (
    <section className="ka-2fa__group" aria-labelledby="passkey-group">
      <div className="ka-2fa__head">
        <h3 id="passkey-group">Passkey</h3>
        {canUse && (
          <button type="button" onClick={() => show({ name: 'identify', task: 'add' })} className="ka-btn min-h-11">
            เพิ่ม passkey
          </button>
        )}
      </div>
      <ul className="ka-2fa__rows">
        {passkeys.map((passkey) => (
          <li key={passkey.passkey_id} className="ka-2fa__row">
            <PasskeyIcon />
            <div>
              <strong>{passkey.passkey_name}</strong>
              <p>{passkeyDetail(passkey)}</p>
            </div>
            <button
              type="button"
              aria-label={`ลบ ${passkey.passkey_name}`}
              onClick={() => show({ name: 'identify', task: 'remove', passkey })}
              className="ka-btn min-h-11"
            >
              ลบ
            </button>
          </li>
        ))}
      </ul>
      {passkeys.length === 1 && <p className="ka-2fa__note">มีอันเดียว ควรเพิ่มอีกเครื่องไว้สำรอง</p>}
    </section>
  );
  const alert = formError && (
    <p role="alert" className={`ka-banner ${formError.warning ? 'ka-banner--warning' : 'ka-banner--danger'}`}>{formError.text}</p>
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
            {view.done && <p role="status" className="ka-banner ka-banner--success">{view.done}</p>}
            {status && hasPasskey && passkeyRows(status)}
            {status && (
              <div className="ka-2fa__rows">
                {!hasPasskey && (
                  <div className="ka-2fa__row">
                    <PasskeyIcon />
                    <div>
                      <strong>Passkey</strong>
                      <p>{canUse ? 'ลายนิ้วมือ ใบหน้า หรือ PIN' : 'เบราว์เซอร์นี้เพิ่ม passkey ไม่ได้'}</p>
                    </div>
                    {canUse && (
                      <button type="button" aria-label="เพิ่ม passkey" onClick={() => show({ name: 'identify', task: 'add' })} className="ka-btn min-h-11">
                        เพิ่ม
                      </button>
                    )}
                  </div>
                )}
                {row('แอปยืนยันตัวตน', hasPasskey ? 'ใช้ได้เมื่อไม่มี passkey' : `ใช้มาตั้งแต่ ${formatThaiDate(status.enabled_at)}`, 'เปลี่ยนเครื่อง', 'change')}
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
      const danger = DANGER.includes(view.task);
      if (view.task === 'add' && status && !hasPasskey) text.description = 'ต่อไปจะเข้าสู่ระบบด้วย passkey แทนรหัสจากแอป';
      if (view.task === 'remove' && status?.passkeys.length === 1) text.description += '\nครั้งหน้าเข้าสู่ระบบด้วยรหัสจากแอป';
      return {
        ...text,
        size: 'compact',
        footer: (
          <>
            {cancel('ยกเลิก', () => toOverview())}
            {/* Not disabled while the device is asked, which would drop the focus; a second press is ignored. */}
            <button type="submit" form={FORM} disabled={sending} aria-busy={pending} className={`ka-btn min-h-11 ${danger ? 'ka-btn--danger' : 'ka-btn--primary'}`}>
              {usesDevice && !danger ? <><PasskeyIcon />ยืนยันด้วย passkey</> : submitLabel}
            </button>
          </>
        ),
        body: (
          <form id={FORM} onSubmit={submit} noValidate className="ka-2fa__dialog">
            {view.passkey && <p className="[overflow-wrap:anywhere]"><strong>{view.passkey.passkey_name}</strong></p>}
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
            {usesDevice ? (
              <button type="button" disabled={sending} className="ka-2fa__switch" onClick={() => switchTo(false)}>
                ใช้รหัสสำรอง
              </button>
            ) : (
              <CodeField
                kind={kind}
                value={code}
                onChange={setCode}
                error={codeError}
                pending={pending}
                autoFocus={!byDevice}
                action={hasPasskey ? canUse && (
                  <button type="button" disabled={pending} className="ka-2fa__switch" onClick={() => switchTo(true)}>
                    ใช้ passkey
                  </button>
                ) : (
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
                )}
              />
            )}
            {asking && <p role="status" className="ka-2fa__note">ทำต่อในหน้าต่างของเครื่อง</p>}
            {alert}
          </form>
        ),
      };
    }
    if (view.name === 'name') {
      return {
        title: 'ตั้งชื่อ passkey',
        size: 'compact',
        footer: (
          <>
            {cancel('ยกเลิก', () => toOverview())}
            <button type="submit" form={FORM} disabled={sending} aria-busy={pending} className="ka-btn ka-btn--primary min-h-11">
              สร้าง passkey
            </button>
          </>
        ),
        body: (
          <form id={FORM} onSubmit={submit} noValidate className="ka-2fa__dialog">
            <div className="ka-field" data-invalid={nameError ? '' : undefined}>
              <label htmlFor="passkey_name" className="ka-label">ชื่อ</label>
              <input
                ref={nameInput}
                id="passkey_name"
                type="text"
                autoComplete="off"
                maxLength={NAME_LENGTH}
                value={name}
                onChange={(event) => setName(event.target.value)}
                readOnly={pending}
                autoFocus
                className="ka-input"
                aria-invalid={nameError ? true : undefined}
                aria-describedby={nameError ? 'passkey_name_help passkey_name_error' : 'passkey_name_help'}
              />
              <p id="passkey_name_help" className="ka-help">ไว้ดูว่าอันไหนอยู่เครื่องไหน</p>
              {nameError && <p id="passkey_name_error" role="alert" className="ka-error">{nameError}</p>}
            </div>
            {asking && <p role="status" className="ka-2fa__note">ทำต่อในหน้าต่างของเครื่อง</p>}
            {alert}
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
            {cancel('ยกเลิก', () => toOverview())}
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
          {formError && <p role="alert" className="ka-error">{formError.text}</p>}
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
        if (sending) return;
        if (view.name === 'codes' && !kept) setFormError({ text: 'เก็บรหัสก่อน แล้วเลือก "เก็บรหัสไว้แล้ว"' });
        else onClose();
      }}
      closeOnBackdrop={slipCloses}
      closeOnEscape={view.name !== 'codes' && !sending}
      className="ka-2fa__window"
      {...shell}
    >
      <ViewBody key={view.name} replaces={moved}>{body}</ViewBody>
    </Modal>
  );
}
