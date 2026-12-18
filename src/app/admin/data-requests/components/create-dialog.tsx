'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { isAxiosError } from 'axios';
import DateField, { type DatePreset } from '@/components/DateField';
import Modal from '@/components/Modal';
import { getApiErrorMessage } from '@/lib/api-error';
import { DATA_REQUEST_SUBJECT_LABELS, earliestReceivedDate, receivedAtOf } from '@/lib/data-request';
import { todayLocalIso } from '@/lib/date-format';
import DataRequestModel from '@/models/data-request';
import type { DataRequestKind, DataRequestSubject } from '@/types/data-request';

const dataRequestModel = new DataRequestModel();
const DATE_PRESETS: DatePreset[] = [
  { label: 'วันนี้', days: 0 },
  { label: 'เมื่อวาน', days: -1 },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// The API's own rule for a phone number (kan-product-api src/common/phone.ts).
const PHONE = /^(?=[0-9+\-\s()]+$)\D*(?:\d\D*){9,15}$/;

// What happens next, so staff can tell the customer before the request is saved.
const NOTES: Record<DataRequestSubject, Record<DataRequestKind, string>> = {
  member: {
    deletion: 'ลูกค้าต้องกดลิงก์ในอีเมลเอง บัญชีจึงถูกลบ',
    copy: 'ลูกค้าดาวน์โหลดเองจากลิงก์ในอีเมลของบัญชี',
  },
  guest: {
    deletion: 'ร้านต้องเก็บข้อมูลคำสั่งซื้ออย่างน้อย 5 ปี จึงยังลบให้ไม่ได้ รับคำขอไว้เพื่อแจ้งผลกับลูกค้า',
    copy: 'ต้องโทรกลับก่อน จึงเปิดข้อมูลอ่านให้ลูกค้าฟังได้',
  },
};

type Field = 'email' | 'code' | 'phone' | 'date';

interface CreateDialogProps {
  onClose: () => void;
  onCreated: (dataRequestId: string) => void;
}

export default function CreateDialog({ onClose, onCreated }: CreateDialogProps) {
  const id = useId();
  const [subject, setSubject] = useState<DataRequestSubject>('member');
  const [kind, setKind] = useState<DataRequestKind>('deletion');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [date, setDate] = useState(todayLocalIso);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  // A refused save gives the focus to what it is about; the button lost it while it was disabled.
  const focusAfter = useRef('');

  useEffect(() => {
    if (saving || !focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = '';
  }, [saving]);

  const guest = subject === 'guest';

  const edit = (field: Field, change: () => void) => {
    change();
    setFailure('');
    if (errors[field]) setErrors({ ...errors, [field]: undefined });
  };

  function validate(): Partial<Record<Field, string>> {
    const found: Partial<Record<Field, string>> = {};
    if (guest) {
      if (!code.trim()) found.code = 'กรอกเลขคำสั่งซื้อ';
      if (!PHONE.test(phone.trim())) found.phone = phone.trim() ? 'เบอร์โทรไม่ถูกต้อง' : 'กรอกเบอร์โทร';
    } else if (!EMAIL.test(email.trim())) {
      found.email = email.trim() ? 'อีเมลไม่ถูกต้อง' : 'กรอกอีเมล';
    }
    if (!date) found.date = 'เลือกวันที่ลูกค้าแจ้ง';
    return found;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const found = validate();
    setErrors(found);
    setFailure('');
    const [firstWrong] = Object.keys(found);
    if (firstWrong) {
      document.getElementById(`${id}-${firstWrong}`)?.focus();
      return;
    }
    setSaving(true);
    try {
      const received_at = receivedAtOf(date);
      const created = guest
        ? await dataRequestModel.createForGuest({ kind, code: code.trim(), phone: phone.trim(), received_at })
        : await dataRequestModel.createForMember({ kind, email: email.trim(), received_at });
      onCreated(created.dataRequestId);
    } catch (err) {
      const message = getApiErrorMessage(err);
      const wrongEmail = !guest && isAxiosError(err) && err.response?.status === 404;
      if (wrongEmail) setErrors({ email: message });
      else setFailure(message);
      focusAfter.current = `${id}-${wrongEmail ? 'email' : 'failure'}`;
      setSaving(false);
    }
  }

  const textField = (
    field: 'email' | 'code' | 'phone',
    label: string,
    value: string,
    change: (value: string) => void,
    { help, ...input }: { type?: string; inputMode?: 'tel'; maxLength: number; help?: string },
  ) => (
    <div className="ka-field" data-invalid={errors[field] ? true : undefined}>
      <label htmlFor={`${id}-${field}`} className="ka-label">
        {label}
      </label>
      <input
        {...input}
        id={`${id}-${field}`}
        className="ka-input"
        autoComplete="off"
        value={value}
        disabled={saving}
        aria-invalid={errors[field] ? true : undefined}
        aria-describedby={
          [help && `${id}-${field}-help`, errors[field] && `${id}-${field}-error`].filter(Boolean).join(' ') || undefined
        }
        onChange={(event) => edit(field, () => change(event.target.value))}
      />
      {help && (
        <span id={`${id}-${field}-help`} className="ka-help">
          {help}
        </span>
      )}
      {errors[field] && (
        <span id={`${id}-${field}-error`} className="ka-error" role="alert">
          {errors[field]}
        </span>
      )}
    </div>
  );

  const choice = <T extends string>(
    label: string,
    value: T,
    change: (value: T) => void,
    choices: { value: T; label: string }[],
  ) => (
    <div className="ka-field">
      <span className="ka-label">{label}</span>
      <div className="ka-seg" role="group" aria-label={label}>
        {choices.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            disabled={saving}
            onClick={() => {
              change(option.value);
              setErrors({});
              setFailure('');
            }}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!saving) onClose();
      }}
      title="รับคำขอ"
      size="standard"
      guardUnsaved
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      footer={
        <>
          <button type="button" className="ka-btn min-h-11" disabled={saving} onClick={onClose}>
            ยกเลิก
          </button>
          <button type="submit" form={`${id}-form`} className="ka-btn ka-btn--primary min-h-11" disabled={saving}>
            {saving ? 'กำลังบันทึก...' : 'บันทึกคำขอ'}
          </button>
        </>
      }
    >
      <form id={`${id}-form`} className="ka-dr-form" noValidate onSubmit={(event) => void save(event)}>
        {choice('ลูกค้า', subject, setSubject, [
          { value: 'member', label: DATA_REQUEST_SUBJECT_LABELS.member },
          { value: 'guest', label: DATA_REQUEST_SUBJECT_LABELS.guest },
        ])}
        {choice('คำขอ', kind, setKind, [
          { value: 'deletion', label: guest ? 'ลบข้อมูล' : 'ลบบัญชี' },
          { value: 'copy', label: 'ขอสำเนาข้อมูล' },
        ])}
        {guest ? (
          <>
            {textField('code', 'เลขคำสั่งซื้อ', code, setCode, { maxLength: 255 })}
            {textField('phone', 'เบอร์โทรของผู้สั่ง', phone, setPhone, {
              type: 'tel',
              inputMode: 'tel',
              maxLength: 30,
              help: 'ลบบัญชีแล้วแต่ค้นไม่พบ ให้ลองเบอร์ผู้รับ',
            })}
          </>
        ) : (
          textField('email', 'อีเมลของบัญชี', email, setEmail, { type: 'email', maxLength: 254 })
        )}
        <div className="ka-field" data-invalid={errors.date ? true : undefined}>
          <label htmlFor={`${id}-date`} className="ka-label">
            วันที่ลูกค้าแจ้ง
          </label>
          <DateField
            id={`${id}-date`}
            label="วันที่ลูกค้าแจ้ง"
            value={date}
            min={earliestReceivedDate()}
            max={todayLocalIso()}
            presets={DATE_PRESETS}
            disabled={saving}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={errors.date ? `${id}-date-error` : undefined}
            onChange={(value) => edit('date', () => setDate(value))}
          />
          {errors.date && (
            <span id={`${id}-date-error`} className="ka-error" role="alert">
              {errors.date}
            </span>
          )}
        </div>
        {failure ? (
          <p id={`${id}-failure`} tabIndex={-1} role="alert" className="ka-banner ka-banner--danger">
            {failure}
          </p>
        ) : (
          <p className="ka-banner ka-banner--info">{NOTES[subject][kind]}</p>
        )}
      </form>
    </Modal>
  );
}
