'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import Popover from '@/components/Popover';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { todayLocalIso } from '@/lib/date-format';
import {
  TH_MONTHS, TH_WEEKDAYS, TH_WEEKDAYS_SHORT, addDays, addMonths, clampIso, formatDateField, formatDateLong, inRange,
  boundRange, invalidDateMessage, isoToDate, monthGrid, moveByKey, parseDateText, rangeMessage,
} from '@/lib/date-field';

export interface DatePreset {
  label: string;
  /** Days from today: 0 today, 1 tomorrow, -1 yesterday. */
  days: number;
}

export const DEFAULT_DATE_PRESETS: DatePreset[] = [
  { label: 'วันนี้', days: 0 },
  { label: 'พรุ่งนี้', days: 1 },
  { label: 'อีก 7 วัน', days: 7 },
];

interface DateFieldProps {
  id?: string;
  /** `YYYY-MM-DD`, or `''` for no date: the same value a native date input holds. */
  value: string;
  /** Called with `YYYY-MM-DD`, or `''` when the field is cleared or holds text that is not an allowed date. */
  onChange: (value: string) => void;
  /** What the date is for ("วันที่เป้าหมาย"); names the calendar panel and the phone sheet. */
  label: string;
  min?: string;
  max?: string;
  /** Said for a typed day before `min`, in place of the general range message. */
  minMessage?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  /** Shortcut buttons under the calendar; `[]` shows none. Those outside min/max are left out. */
  presets?: DatePreset[];
  className?: string;
  'aria-invalid'?: boolean | 'true' | 'false';
  'aria-describedby'?: string;
}

type View = { year: number; month: number };

const viewOf = (iso: string): View => {
  const date = isoToDate(iso) ?? new Date();
  return { year: date.getFullYear(), month: date.getMonth() };
};

const CalendarIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8 3v3M16 3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
  </svg>
);

const Chevron = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={d} />
  </svg>
);

/**
 * A date input in Thai: shows "7 ธ.ค. 2569", accepts typed dates (`7/12/2569`, `7.12.69`, `7/12/2026`)
 * and opens a Buddhist-era calendar from its button (a bottom sheet on phones). Its value is the
 * native `YYYY-MM-DD` string, so it replaces the browser's native date input without touching the data sent.
 */
export default function DateField({
  id, value, onChange, label, min: minProp, max: maxProp, minMessage, required = false, disabled = false, placeholder = 'วว/ดด/ปปปป',
  presets = DEFAULT_DATE_PRESETS, className, 'aria-invalid': ariaInvalid, 'aria-describedby': ariaDescribedBy,
}: DateFieldProps) {
  // Every use below sees the caller's range narrowed to พ.ศ. 2443–2742, the years typing accepts (TASK-0391 F7).
  const { min, max } = boundRange(minProp, maxProp);
  const uid = useId();
  const inputId = id ?? `${uid}-input`;
  const errorId = `${uid}-error`;
  const fieldRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLTableElement>(null);
  const wantFocus = useRef(false);
  const emitted = useRef(value);
  const touch = useMediaQuery('(max-width: 767px)');
  const inputRef = useRef<HTMLInputElement>(null);

  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'days' | 'months'>('days');
  const [view, setView] = useState<View>(() => viewOf(value));
  const [focusIso, setFocusIso] = useState(value);

  // A value set from outside (form reset, a loaded document) replaces whatever was typed.
  useEffect(() => {
    if (value === emitted.current) return;
    emitted.current = value;
    setText(null);
    setError(null);
  }, [value]);

  // Move focus to the roving day after the calendar opens or a key moves it. A frame later, so it lands
  // after the phone sheet's own first-focus.
  useEffect(() => {
    if (!open || mode !== 'days' || !wantFocus.current) return;
    const frame = requestAnimationFrame(() => {
      const target = gridRef.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]');
      if (!target) return;
      wantFocus.current = false;
      target.focus();
    });
    return () => cancelAnimationFrame(frame);
  });

  // A form that relies on the browser's own validation also stops on text that is not an allowed date.
  useEffect(() => {
    inputRef.current?.setCustomValidity(error ?? '');
  }, [error]);

  const emit = (next: string) => {
    emitted.current = next;
    if (next !== value) onChange(next);
  };

  const commit = () => {
    if (text === null) return;
    const typed = text.trim();
    if (!typed) {
      setText(null);
      setError(null);
      emit('');
      return;
    }
    const iso = parseDateText(typed);
    const problem = iso ? (minMessage && minProp && iso < minProp ? minMessage : rangeMessage(iso, minProp, maxProp)) : invalidDateMessage(typed);
    if (problem || !iso) {
      setError(problem);
      emit('');
      return;
    }
    setText(null);
    setError(null);
    emit(iso);
  };

  const today = todayLocalIso();
  const openCalendar = () => {
    if (disabled) return;
    const typed = text !== null ? parseDateText(text) : null;
    const base = clampIso(typed ?? (isoToDate(value) ? value : today), min, max);
    setView(viewOf(base));
    setFocusIso(base);
    setMode('days');
    wantFocus.current = true;
    // The phone sheet hands focus back to whatever had it when it opened; a tap does not focus a button on iOS.
    buttonRef.current?.focus();
    setOpen(true);
  };

  /** `always` after a pick; `lost` (Esc, outside click) only when focus fell to the page, not to another control. */
  const close = (returnFocus: 'always' | 'lost' | 'never') => {
    setOpen(false);
    setMode('days');
    if (returnFocus === 'never') return;
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (returnFocus === 'always' || !active || active === document.body) buttonRef.current?.focus();
    });
  };

  const pick = (iso: string) => {
    setText(null);
    setError(null);
    emit(iso);
    close('always');
  };

  const clear = () => {
    setText(null);
    setError(null);
    emit('');
    close('always');
  };

  const onInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'ArrowDown' && !event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      commit();
      openCalendar();
    }
  };

  const onGridKeyDown = (event: KeyboardEvent<HTMLTableElement>) => {
    const next = moveByKey(focusIso, event.key, event.shiftKey, min, max);
    if (!next) return;
    event.preventDefault();
    setFocusIso(next);
    setView(viewOf(next));
    wantFocus.current = true;
  };

  const viewMonth = `${view.year}-${String(view.month + 1).padStart(2, '0')}`;
  const atStart = mode === 'days' ? viewMonth <= min.slice(0, 7) : view.year <= Number(min.slice(0, 4));
  const atEnd = mode === 'days' ? viewMonth >= max.slice(0, 7) : view.year >= Number(max.slice(0, 4));

  const stepView = (dir: number) => {
    // aria-disabled rather than disabled, so a focused arrow keeps focus inside the calendar at the range's edge.
    if (dir < 0 ? atStart : atEnd) return;
    if (mode === 'months') {
      setView((current) => ({ ...current, year: current.year + dir }));
      return;
    }
    setView((current) => {
      const date = new Date(current.year, current.month + dir, 1);
      return { year: date.getFullYear(), month: date.getMonth() };
    });
  };

  const pickMonth = (month: number) => {
    const day = isoToDate(focusIso)?.getDate() ?? 1;
    const last = new Date(view.year, month + 1, 0).getDate();
    const iso = clampIso(`${view.year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`, min, max);
    setView({ year: view.year, month });
    setFocusIso(iso);
    setMode('days');
    wantFocus.current = true;
  };

  const days = monthGrid(view.year, view.month);
  const inView = (iso: string) => days.includes(iso) && isoToDate(iso)?.getMonth() === view.month;
  // The one day Tab reaches in the grid: the focused day if shown, else the value, today or the first allowed day.
  const roving = [focusIso, value, today].find((iso) => iso && inView(iso) && inRange(iso, min, max))
    ?? days.find((iso) => inView(iso) && inRange(iso, min, max))
    ?? '';
  const visiblePresets = presets
    .map((preset) => ({ ...preset, iso: addDays(today, preset.days) }))
    .filter((preset) => inRange(preset.iso, min, max));
  const title = mode === 'days' ? `${TH_MONTHS[view.month]} ${view.year + 543}` : `ปี ${view.year + 543}`;

  const shown = text ?? formatDateField(value);
  const invalid = !!error || ariaInvalid === true || ariaInvalid === 'true';
  const describedBy = [error ? errorId : null, ariaDescribedBy].filter(Boolean).join(' ') || undefined;
  const fieldClass = ['ka-datefield', className].filter(Boolean).join(' ');

  return (
    <>
      <div className="ka-datefield-group">
        <div ref={fieldRef} className={fieldClass} data-invalid={invalid || undefined} data-disabled={disabled || undefined}>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            autoComplete="off"
            className="ka-datefield__input"
            value={shown}
            placeholder={placeholder}
            disabled={disabled}
            required={required}
            aria-required={required || undefined}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            onChange={(event) => { setText(event.target.value); setError(null); }}
            onBlur={commit}
            onKeyDown={onInputKeyDown}
          />
          {!required && !disabled && (value || text) && (
            <button type="button" className="ka-datefield__btn" aria-label="ล้างวันที่" onClick={clear}>
              <Chevron d="M6 18 18 6M6 6l12 12" />
            </button>
          )}
          <button
            ref={buttonRef}
            type="button"
            className="ka-datefield__btn ka-datefield__btn--cal"
            aria-label="เปิดปฏิทิน"
            aria-haspopup="dialog"
            aria-expanded={open}
            disabled={disabled}
            onClick={() => (open ? close('never') : openCalendar())}
          >
            <CalendarIcon />
          </button>
        </div>
        {/* Always mounted, so screen readers announce the error when it is put in (TASK-0391 F4). */}
        <div className="ka-datefield__live" aria-live="polite">
          {error && (
            <span id={errorId} className="ka-error">
              <Chevron d="M12 8v5M12 16.5v.01M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z" />
              {error}
            </span>
          )}
        </div>
      </div>

      <Popover open={open} onClose={() => close('lost')} anchorRef={fieldRef} title={`เลือก${label}`} width={touch ? 360 : 328}>
        <div className="ka-datecal">
          <div className="ka-datecal__head">
            <button
              type="button"
              className="ka-datecal__title"
              aria-label={mode === 'days' ? `${title} เลือกเดือนและปี` : `${title} กลับไปเลือกวัน`}
              onClick={() => setMode(mode === 'days' ? 'months' : 'days')}
            >
              <span aria-live="polite">{title}</span>
              <span className="ka-datecal__caret" data-open={mode === 'months' || undefined}><Chevron d="m6 9 6 6 6-6" /></span>
            </button>
            <button type="button" className="ka-datecal__nav" aria-label={mode === 'days' ? 'เดือนก่อนหน้า' : 'ปีก่อนหน้า'} aria-disabled={atStart || undefined} onClick={() => stepView(-1)}>
              <Chevron d="m15 18-6-6 6-6" />
            </button>
            <button type="button" className="ka-datecal__nav" aria-label={mode === 'days' ? 'เดือนถัดไป' : 'ปีถัดไป'} aria-disabled={atEnd || undefined} onClick={() => stepView(1)}>
              <Chevron d="m9 18 6-6-6-6" />
            </button>
          </div>

          {mode === 'days' ? (
            <table ref={gridRef} className="ka-datecal__grid" aria-label={title} onKeyDown={onGridKeyDown}>
              <thead>
                <tr>
                  {TH_WEEKDAYS_SHORT.map((day, index) => (
                    <th key={day} scope="col" abbr={TH_WEEKDAYS[index]}>{day}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[0, 1, 2, 3, 4, 5].map((week) => (
                  <tr key={week}>
                    {days.slice(week * 7, week * 7 + 7).map((iso) => {
                      const isToday = iso === today;
                      return (
                        <td key={iso}>
                          <button
                            type="button"
                            className="ka-datecal__day"
                            tabIndex={iso === roving ? 0 : -1}
                            disabled={!inRange(iso, min, max)}
                            data-outside={!inView(iso) || undefined}
                            aria-pressed={iso === value}
                            aria-current={isToday ? 'date' : undefined}
                            aria-label={`${formatDateLong(iso)}${isToday ? ' (วันนี้)' : ''}`}
                            onClick={() => pick(iso)}
                            onFocus={() => setFocusIso(iso)}
                          >
                            {Number(iso.slice(8))}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className="ka-datecal__months">
              {TH_MONTHS.map((name, month) => {
                const firstIso = `${view.year}-${String(month + 1).padStart(2, '0')}-01`;
                const lastIso = addDays(addMonths(firstIso, 1), -1);
                const selectable = (!max || firstIso <= max) && (!min || lastIso >= min);
                const current = today.slice(0, 7) === firstIso.slice(0, 7);
                return (
                  <button
                    key={name}
                    type="button"
                    className="ka-datecal__month"
                    disabled={!selectable}
                    aria-pressed={value.slice(0, 7) === firstIso.slice(0, 7)}
                    aria-current={current ? 'date' : undefined}
                    onClick={() => pickMonth(month)}
                  >
                    {name}
                  </button>
                );
              })}
            </div>
          )}

          {(visiblePresets.length > 0 || !required) && (
            <div className="ka-datecal__presets">
              {visiblePresets.map((preset) => (
                <button key={preset.label} type="button" className="ka-datecal__chip" onClick={() => pick(preset.iso)}>
                  {preset.label}
                </button>
              ))}
              {!required && (
                <button type="button" className="ka-datecal__clear" onClick={clear}>ล้าง</button>
              )}
            </div>
          )}
        </div>
      </Popover>
    </>
  );
}
