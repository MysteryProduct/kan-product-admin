'use client';
import { useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import Modal from '@/components/Modal';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDateTime } from '@/lib/date-format';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import type { StoreAmountMismatch } from '@/types/store-fulfillment';
import { formatBaht } from '../lib/sf-display';

const storeFulfillmentModel = new StoreFulfillmentModel();
const REASON_MAX = 500;

/**
 * TASK-0498: the customer cannot be reached, so staff close a payment of another amount, or a second one
 * (TASK-0486), without returning it. The shop still holds the money: a payment of another amount still cannot be made
 * again, and a transfer can be recorded later.
 */
export default function MismatchCloseDialog({
  row,
  age,
  phone,
  onClose,
  onClosed,
  onStale,
}: {
  row: StoreAmountMismatch;
  /** How long the payment has waited, as the list says it. */
  age: string;
  phone: boolean;
  onClose: () => void;
  onClosed: () => void;
  /** Refused because the row changed meanwhile: read the list afresh. */
  onStale: () => void;
}) {
  const reasonId = useId();
  const errorId = useId();
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lands after a render; this stops a second press in the same moment.
  const inFlight = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  async function submit() {
    if (inFlight.current) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setMissing(true);
      reasonRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await storeFulfillmentModel.closeAmountMismatch(row.attemptId, trimmed);
      onClosed();
    } catch (err) {
      setError(getApiErrorMessage(err));
      if (isAxiosError(err) && err.response?.status === 409) onStale();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) onClose();
      }}
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      guardUnsaved
      title="ปิดโดยไม่คืนเงิน"
      size="standard"
      placement={phone ? 'sheet' : 'center'}
      className="ka-sf-hc-modal"
      footer={
        <>
          <button type="button" className="ka-btn min-h-11" onClick={onClose} disabled={busy}>
            ยกเลิก
          </button>
          <button
            type="button"
            className="ka-btn ka-btn--danger min-h-11"
            onClick={() => void submit()}
            disabled={busy}
            aria-busy={busy}
          >
            {busy ? 'กำลังปิด…' : 'ปิดโดยไม่คืนเงิน'}
          </button>
        </>
      }
    >
      <div className="ka-sf-hc-body">
        <dl className="ka-sf-hc-facts">
          <dt>คำสั่งซื้อ</dt>
          <dd className="font-semibold">{row.saleOrderCode ?? 'ไม่มีเลขใบสั่งขาย'}</dd>
          {/* Omise may have returned part of a card payment: the API works out the rest as it closes. */}
          <dt>{row.method === 'card' ? 'ยอดที่จ่ายมา' : 'ยอดที่ยังไม่คืน'}</dt>
          <dd className="ka-sf-num font-semibold">
            {row.chargedAmount === null ? 'ดูใน Omise' : formatBaht(row.chargedAmount)}
          </dd>
          <dt>จ่ายเมื่อ</dt>
          <dd>
            {formatThaiDateTime(row.createdAt)} ({age})
          </dd>
        </dl>
        <div className="ka-sf-hc-explain">
          <p>ใช้เมื่อติดต่อลูกค้าเพื่อโอนคืนไม่ได้</p>
          {row.kind !== 'order_purged' && (
            <p className="ka-sf-cap">
              หลังปิด ลูกค้าลบบัญชีได้ {row.kind === 'duplicate' ? 'คำสั่งซื้อไม่เปลี่ยน' : 'แต่ยังจ่ายรายการนี้ใหม่ไม่ได้'}
            </p>
          )}
          {row.method === 'card' && <p className="ka-sf-cap">ถ้า Omise คืนไปบางส่วน ระบบหักออกให้ตอนปิด</p>}
          <p className="ka-sf-cap">ถ้าลูกค้าติดต่อมาภายหลัง ยังบันทึกโอนคืนได้</p>
        </div>
        {error && (
          <p role="alert" className="ka-banner ka-banner--danger break-words">
            ปิดไม่สำเร็จ: {error}
          </p>
        )}
        <div className="ka-sf-hc-field">
          <label htmlFor={reasonId} className="ka-sf-d-label">
            เหตุผลที่ปิด (จำเป็น)
          </label>
          <textarea
            ref={reasonRef}
            id={reasonId}
            className="ka-textarea"
            rows={3}
            maxLength={REASON_MAX}
            value={reason}
            disabled={busy}
            placeholder="เช่น โทร 3 ครั้ง ไม่มีคนรับ"
            aria-invalid={missing || undefined}
            aria-describedby={missing ? errorId : undefined}
            onChange={(event) => {
              setReason(event.target.value);
              if (missing && event.target.value.trim()) setMissing(false);
            }}
          />
          {missing && (
            <p id={errorId} className="ka-sf-error">
              กรุณาระบุเหตุผล (ไม่เกิน {REASON_MAX} ตัวอักษร)
            </p>
          )}
        </div>
      </div>
    </Modal>
  );
}
