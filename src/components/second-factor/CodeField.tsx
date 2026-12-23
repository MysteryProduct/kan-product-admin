'use client';

import { useEffect, useId, useRef } from 'react';

export type CodeKind = 'app' | 'recovery';

/** A new object for every refusal, so the same text twice still brings the focus back. */
export interface FormError {
  text: string;
}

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
  label: string;
  labelClassName?: string;
  value: string;
  onChange: (value: string) => void;
  error: FormError | null;
  pending: boolean;
  autoFocus?: boolean;
}

export default function CodeField({
  kind,
  label,
  labelClassName = 'ka-label',
  value,
  onChange,
  error,
  pending,
  autoFocus = false,
}: CodeFieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!error) return;
    input.current?.focus();
    input.current?.select();
  }, [error]);

  return (
    <div className="ka-field" data-invalid={error ? '' : undefined}>
      <label htmlFor={id} className={labelClassName}>
        {label}
      </label>
      <input
        ref={input}
        id={id}
        name="code"
        type="text"
        inputMode={kind === 'app' ? 'numeric' : 'text'}
        autoComplete={kind === 'app' ? 'one-time-code' : 'off'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        maxLength={20}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        // Not disabled while waiting: a disabled field drops the focus.
        readOnly={pending}
        autoFocus={autoFocus}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="ka-input ka-2fa__code"
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="ka-error">
          {error.text}
        </p>
      )}
    </div>
  );
}
