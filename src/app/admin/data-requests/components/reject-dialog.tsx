'use client';

import { useEffect, useId, useRef, useState } from 'react';
import CustomSelect from '@/components/CustomSelect';
import Modal from '@/components/Modal';
import { getApiErrorMessage } from '@/lib/api-error';
import { OTHER_REASON, REJECT_REASONS, rejectReasonText } from '@/lib/data-request';

// The API takes 500 characters, the chosen reason and ": " included.
const DETAIL_MAX_LENGTH = 450;
/** The API's answer to a reason that holds an email address or a phone number. */
const CONTACT_DETAIL = 'เหตุผลต้องไม่มีอีเมลหรือเบอร์โทรของลูกค้า';

interface RejectDialogProps {
  /** A link was mailed, and refusing the request voids it. */
  linkSent: boolean;
  onClose: () => void;
  /** Rejects with what the API said when the request could not be refused. */
  onReject: (reason: string) => Promise<void>;
}

export default function RejectDialog({ linkSent, onClose, onReject }: RejectDialogProps) {
  const id = useId();
  const [reason, setReason] = useState<string>(REJECT_REASONS[0]);
  const [detail, setDetail] = useState('');
  const [error, setError] = useState('');
  const [failure, setFailure] = useState('');
  const [saving, setSaving] = useState(false);
  // A refused save gives the focus to what it is about; the button lost it while it was disabled.
  const focusAfter = useRef('');

  useEffect(() => {
    if (saving || !focusAfter.current) return;
    document.getElementById(focusAfter.current)?.focus();
    focusAfter.current = '';
  }, [saving]);
  const needsDetail = reason === OTHER_REASON;

  async function reject() {
    if (needsDetail && !detail.trim()) {
      setError('กรอกรายละเอียด');
      document.getElementById(`${id}-detail`)?.focus();
      return;
    }
    setSaving(true);
    setError('');
    setFailure('');
    try {
      await onReject(rejectReasonText(reason, detail));
    } catch (err) {
      const message = getApiErrorMessage(err);
      if (message === CONTACT_DETAIL) setError('ลบอีเมลหรือเบอร์โทรของลูกค้าออก');
      else setFailure(message);
      focusAfter.current = `${id}-${message === CONTACT_DETAIL ? 'detail' : 'failure'}`;
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!saving) onClose();
      }}
      title="ปฏิเสธคำขอ"
      size="standard"
      guardUnsaved
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      footer={
        <>
          <button type="button" className="ka-btn min-h-11" disabled={saving} onClick={onClose}>
            กลับ
          </button>
          <button
            type="button"
            className="ka-btn ka-btn--danger min-h-11"
            disabled={saving}
            onClick={() => void reject()}
          >
            {saving ? 'กำลังบันทึก...' : 'ปฏิเสธคำขอ'}
          </button>
        </>
      }
    >
      <div className="ka-dr-form">
        <CustomSelect
          label="เหตุผลที่แจ้งลูกค้า"
          value={reason}
          disabled={saving}
          options={REJECT_REASONS.map((value) => ({ value, label: value }))}
          onChange={(value) => {
            setReason(value);
            setError('');
          }}
        />
        <div className="ka-field" data-invalid={error ? true : undefined}>
          <label htmlFor={`${id}-detail`} className="ka-label">
            {needsDetail ? 'รายละเอียด' : 'รายละเอียด (ไม่บังคับ)'}
          </label>
          <textarea
            id={`${id}-detail`}
            className="ka-textarea"
            rows={3}
            maxLength={DETAIL_MAX_LENGTH}
            value={detail}
            disabled={saving}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-help`}
            onChange={(event) => {
              setDetail(event.target.value);
              setError('');
            }}
          />
          {error ? (
            <span id={`${id}-help`} className="ka-error" role="alert">
              {error}
            </span>
          ) : (
            <span id={`${id}-help`} className="ka-help">
              ห้ามพิมพ์ชื่อ อีเมล หรือเบอร์ของลูกค้า
            </span>
          )}
        </div>
        <p className="ka-banner ka-banner--warning">
          {linkSent ? 'ลิงก์ที่ส่งไปแล้วจะใช้ไม่ได้ และแก้ไขคำขอนี้ไม่ได้อีก' : 'ปฏิเสธแล้วแก้ไขคำขอนี้ไม่ได้อีก'}
        </p>
        {failure && (
          <p id={`${id}-failure`} tabIndex={-1} role="alert" className="ka-banner ka-banner--danger">
            {failure}
          </p>
        )}
      </div>
    </Modal>
  );
}
