'use client';

import { useState } from 'react';
import Button from '@/components/Button';
import DateField, { type DatePreset } from '@/components/DateField';
import Modal from '@/components/Modal';
import { canMoveFinishDate, finishDateNote, finishDayHint } from '@/lib/custom-review';
import { formatThaiDate, todayLocalIso } from '@/lib/date-format';
import type { ReviewDetail } from '@/types/custom-review';

const PRESETS: DatePreset[] = [
  { label: 'อีก 7 วัน', days: 7 },
  { label: 'อีก 14 วัน', days: 14 },
  { label: 'อีก 30 วัน', days: 30 },
];

/** What "กำหนดผลิตเสร็จ" costs the shop, said where the first date is given. */
export const FIRST_DATE_HELP = 'เสร็จช้ากว่านี้ ลูกค้าขอเงินคืนเต็มได้ แม้เลื่อนวัน';

/** True when the field itself already says why its text is no date, so no second message is added. */
export const fieldHasOwnError = (id: string) => {
  const input = document.getElementById(id);
  return input instanceof HTMLInputElement && input.validity.customError;
};

/** TASK-0459: the finish date the shop tells the customer: today or later, never prefilled. */
export function FinishDateField({
  id,
  label,
  value,
  error,
  help,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  error: string;
  help: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const today = todayLocalIso();
  return (
    // Typing takes this message away: DateField reports only a changed date, and then says itself what is wrong.
    <div className="ka-cr-fld" onInput={() => error && onChange(value)}>
      <label htmlFor={id}>
        {label} <span className="ka-cr-req" aria-hidden="true">*</span>
      </label>
      <DateField
        id={id}
        label={label}
        required
        min={today}
        minMessage="เลือกวันย้อนหลังไม่ได้"
        placeholder="เช่น 15/1/2570"
        presets={PRESETS}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${error ? `${id}-err ` : ''}${id}-help`}
        value={value}
        onChange={onChange}
      />
      {error && (
        <span id={`${id}-err`} className="ka-cr-ferr" role="alert">
          <svg className="i i--s" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01" /></svg>
          {error}
        </span>
      )}
      <p id={`${id}-help`} className="ka-cr-help">
        {value && <span>{finishDayHint(value, today)}</span>}
        <span>{help}</span>
      </p>
    </div>
  );
}

export type FinishDateResult = { ok: true } | { ok: false; conflict: boolean; message: string };

/**
 * TASK-0459: the date told to the customer, in the bar after approval, and moving it. A request approved
 * before the date existed has none until staff give it one, which then counts as the first.
 */
export default function FinishDate({
  detail,
  canMove,
  onMove,
  onReload,
}: {
  detail: ReviewDetail;
  canMove: boolean;
  onMove: (date: string) => Promise<FinishDateResult>;
  onReload: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const [error, setError] = useState('');
  const [failure, setFailure] = useState<{ conflict: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const told = detail.finishDate;
  const movable = canMoveFinishDate(detail.status);
  const note = finishDateNote(detail, todayLocalIso());
  if (!told && !movable) return null;

  const id = 'ka-cr-finish-date';
  const verb = told ? 'เลื่อนวัน' : 'ใส่กำหนด';
  const close = () => {
    if (saving) return;
    setOpen(false);
    setDate('');
    setError('');
    setFailure(null);
  };
  const save = async () => {
    if (saving) return;
    if (!date || date === told?.current) {
      if (!fieldHasOwnError(id)) setError(date ? 'เป็นวันเดิม เลือกวันใหม่' : 'เลือกกำหนดผลิตเสร็จ');
      document.getElementById(id)?.focus();
      return;
    }
    setSaving(true);
    setFailure(null);
    const result = await onMove(date);
    setSaving(false);
    if (!result.ok) {
      setFailure(result);
      return;
    }
    setOpen(false);
    setDate('');
  };

  return (
    <div className="ka-cr-job" role="group" aria-label="กำหนดผลิตเสร็จ">
      <div className="ka-cr-bar__p">
        <b>กำหนดผลิตเสร็จ</b>
        <span className="ka-cr-cap ka-cr-dots">
          <span>
            <span className="ka-cr-u">{told ? formatThaiDate(told.current) : 'ยังไม่ได้แจ้ง'}</span>
            {note && (
              <span className="ka-cr-u" data-late={note.late || undefined}>
                {note.text}
              </span>
            )}
          </span>
        </span>
      </div>
      {movable && canMove && (
        <Button variant={told ? 'ghost' : undefined} onClick={() => setOpen(true)}>{verb}</Button>
      )}

      <Modal
        isOpen={open}
        onClose={close}
        title={told ? 'เลื่อนกำหนดผลิตเสร็จ' : 'ใส่กำหนดผลิตเสร็จ'}
        description={detail.code}
        size="standard"
        closeOnBackdrop={!saving}
        closeOnEscape={!saving}
        className="ka-cr-dlg"
        footer={
          failure?.conflict ? (
            <>
              <Button onClick={close}>ปิด</Button>
              <Button
                variant="action"
                onClick={() => {
                  close();
                  onReload();
                }}
              >
                โหลดข้อมูลล่าสุด
              </Button>
            </>
          ) : (
            <>
              <Button onClick={close} disabled={saving}>กลับ</Button>
              <Button variant="action" loading={saving} onClick={() => void save()}>
                {told ? 'เลื่อนวัน' : 'บันทึกกำหนด'}
              </Button>
            </>
          )
        }
      >
        {failure && (
          <div className="ka-cr-ban" role="alert">
            <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9l-6 6M9 9l6 6" /></svg>
            <span>
              <b>{verb}ไม่ได้</b> {failure.message}
            </span>
          </div>
        )}
        {told && (
          <dl className="ka-cr-sum">
            {detail.finishDates.map((entry, i) => (
              <div key={`${entry.date}-${entry.setAt}`}>
                <dt>
                  {i === 0 ? 'แจ้งครั้งแรก' : `เลื่อนครั้งที่ ${i}`}
                  <br />
                  {formatThaiDate(entry.setAt)} · {entry.setBy ?? 'ไม่ทราบชื่อ'}
                </dt>
                <dd><b>{formatThaiDate(entry.date)}</b></dd>
              </div>
            ))}
          </dl>
        )}
        <FinishDateField
          id={id}
          label={told ? 'กำหนดใหม่' : 'กำหนดผลิตเสร็จที่แจ้งลูกค้า'}
          value={date}
          error={error}
          help={told ? `สิทธิ์คืนเงินเต็มยังนับจาก ${formatThaiDate(told.promised)}` : FIRST_DATE_HELP}
          disabled={saving || !!failure?.conflict}
          onChange={(value) => {
            setDate(value);
            setError('');
          }}
        />
      </Modal>
    </div>
  );
}
