'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export type CodeKind = 'app' | 'recovery';

/** A new object for every refusal, so the same text twice still brings the focus back. */
export interface FormError {
  text: string;
  /** Nothing went wrong: the employee closed the device's window, or it closed by itself. */
  warning?: boolean;
}

const DIGITS = 6;
const compact = (value: string) => value.replace(/[\s-]/g, '');

/** Why the typed code cannot be right, before it costs one of the five tries. */
export function codeProblem(kind: CodeKind, value: string): string | null {
  const code = compact(value);
  if (!code) return 'กรุณากรอกรหัส';
  if (kind === 'app') return /^\d{6}$/.test(code) ? null : 'กรอกตัวเลข 6 หลักจากแอป';
  return code.length === 8 ? null : 'กรอกรหัสสำรอง 8 ตัว';
}

interface CodeFieldProps {
  kind: CodeKind;
  value: string;
  onChange: (value: string) => void;
  error?: FormError | null;
  pending: boolean;
  autoFocus?: boolean;
  /** Beside the label, such as the button that switches to a recovery code. */
  action?: ReactNode;
}

export default function CodeField({ kind, value, onChange, error = null, pending, autoFocus = false, action }: CodeFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState(false);

  // The boxes show where the next digit goes, so the caret stays at the end unless all is selected.
  const followSelection = (field: HTMLInputElement) => {
    const { length } = field.value;
    const all = length > 0 && field.selectionStart === 0 && field.selectionEnd === length;
    setSelected(all);
    if (!all && field.selectionStart !== length) field.setSelectionRange(length, length);
  };

  useEffect(() => {
    const field = input.current;
    if (!error || !field) return;
    field.focus();
    // Selected, so typing the next code replaces this one. React's onSelect misses a selection made here.
    field.addEventListener('select', () => setSelected(true), { once: true });
    field.select();
  }, [error]);

  const props = {
    ref: input,
    id,
    name: 'code',
    type: 'text',
    spellCheck: false,
    value,
    // Not disabled while waiting: a disabled field drops the focus.
    readOnly: pending,
    autoFocus,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : undefined,
  };

  return (
    <div className="ka-field" data-invalid={error ? '' : undefined}>
      <div className="ka-2fa__label">
        <label htmlFor={id} className="ka-label">
          {kind === 'app' ? 'รหัส 6 หลักจากแอป' : 'รหัสสำรอง'}
        </label>
        {action}
      </div>
      {kind === 'app' ? (
        <div className="ka-2fa__code" data-invalid={error ? '' : undefined} data-waiting={pending ? '' : undefined}>
          {Array.from({ length: DIGITS }, (_, index) => (
            <span
              key={index}
              aria-hidden="true"
              data-here={index === (selected ? 0 : Math.min(value.length, DIGITS - 1)) ? '' : undefined}
            >
              {value[index]}
            </span>
          ))}
          <input
            {...props}
            inputMode="numeric"
            autoComplete="one-time-code"
            onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, DIGITS))}
            onSelect={(event) => followSelection(event.currentTarget)}
            // The boxes are full: a click means another code, which would not fit after this one.
            // After the browser's own click, which drops a selection that is already there.
            onClick={(event) => {
              const field = event.currentTarget;
              if (value.length === DIGITS) requestAnimationFrame(() => field.select());
            }}
          />
        </div>
      ) : (
        <input
          {...props}
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          maxLength={20}
          placeholder="xxxx-xxxx"
          onChange={(event) => onChange(event.target.value)}
          className="ka-input"
        />
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="ka-error">
          {error.text}
        </p>
      )}
    </div>
  );
}
