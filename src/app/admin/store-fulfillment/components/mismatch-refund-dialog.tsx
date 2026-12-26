'use client';
import { useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import DateField, { type DatePreset } from '@/components/DateField';
import Modal from '@/components/Modal';
import { getApiErrorMessage } from '@/lib/api-error';
import { todayLocalIso } from '@/lib/date-format';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import type { StoreAmountMismatch } from '@/types/store-fulfillment';
import { formatBaht } from '../lib/sf-display';

const storeFulfillmentModel = new StoreFulfillmentModel();
const DATE_PRESETS: DatePreset[] = [
  { label: 'วันนี้', days: 0 },
  { label: 'เมื่อวาน', days: -1 },
];

/**
 * TASK-0492: a PromptPay payment of another amount, which Omise cannot refund. Staff transfer it back
 * themselves and record the transfer here; the API compares the amount with Omise before it closes the row.
 */
export default function MismatchRefundDialog({
  row,
  phone,
  onClose,
  onRecorded,
  onStale,
}: {
  row: StoreAmountMismatch;
  phone: boolean;
  onClose: () => void;
  onRecorded: () => void;
  /** Refused because the row changed meanwhile: read the list afresh. */
  onStale: () => void;
}) {
  const uid = useId();
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [date, setDate] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lands after a render; this stops a second press in the same moment.
  const inFlight = useRef(false);

  // Known unless the charge came before the system kept it: staff then read it in Omise.
  const refund = row.chargedAmount ?? Number(amount);
  // A card is refunded in Omise, PromptPay by the shop's own transfer.
  const card = row.method === 'card';
  const problems = {
    amount: refund > 0 ? '' : 'กรุณาระบุยอดที่โอนคืน',
    reference: reference.trim() ? '' : card ? 'กรุณาระบุเลขอ้างอิงการคืนเงิน' : 'กรุณาระบุเลขอ้างอิงการโอน',
    date: date ? '' : card ? 'กรุณาระบุวันที่คืนเงิน' : 'กรุณาระบุวันที่โอนคืน',
  };

  async function submit() {
    if (inFlight.current) return;
    setTried(true);
    const wrong = (['amount', 'reference', 'date'] as const).find((name) => problems[name]);
    if (wrong) {
      document.getElementById(`${uid}-${wrong}`)?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      await storeFulfillmentModel.recordMismatchRefund(row.attemptId, {
        reference: reference.trim(),
        amount: refund,
        transferred_at: new Date(date).toISOString(),
      });
      onRecorded();
    } catch (err) {
      setError(getApiErrorMessage(err));
      if (isAxiosError(err) && err.response?.status === 409) onStale();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const problem = (name: keyof typeof problems) =>
    tried && problems[name] ? (
      <p id={`${uid}-${name}-error`} className="ka-sf-error">
        {problems[name]}
      </p>
    ) : null;
  const invalid = (name: keyof typeof problems) =>
    tried && problems[name]
      ? { 'aria-invalid': true as const, 'aria-describedby': `${uid}-${name}-error` }
      : {};

  return (
    <Modal
      isOpen
      onClose={() => {
        if (!busy) onClose();
      }}
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      guardUnsaved
      title={card ? 'บันทึกการคืนเงิน' : 'บันทึกการโอนคืน'}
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
            className="ka-btn ka-btn--primary min-h-11"
            onClick={() => void submit()}
            disabled={busy}
            aria-busy={busy}
          >
            {busy ? 'กำลังบันทึก…' : card ? 'บันทึกว่าคืนเงินแล้ว' : 'บันทึกว่าโอนคืนแล้ว'}
          </button>
        </>
      }
    >
      <div className="ka-sf-hc-body">
        <dl className="ka-sf-hc-facts">
          <dt>คำสั่งซื้อ</dt>
          <dd className="font-semibold">{row.saleOrderCode ?? 'ไม่มีเลขใบสั่งขาย'}</dd>
          <dt>ยอดที่ต้องชำระ</dt>
          <dd className="ka-sf-num">{formatBaht(row.amount)}</dd>
          {row.chargedAmount !== null && (
            <>
              <dt>{card ? 'ยอดที่ต้องคืน' : 'ยอดที่ต้องโอนคืน'}</dt>
              <dd className="ka-sf-num font-semibold">{formatBaht(row.chargedAmount)}</dd>
            </>
          )}
          <dt>เลขรายการใน Omise</dt>
          <dd>{row.chargeId}</dd>
        </dl>
        <div className="ka-sf-hc-explain">
          <p>{card ? 'คืนเต็มจำนวนใน Omise ก่อน แล้วจึงบันทึก' : 'โอนคืนเต็มจำนวน ไม่หักค่าธรรมเนียม'}</p>
          <p className="ka-sf-cap">หลังบันทึก รายการนี้ปิด และแก้ไขไม่ได้</p>
        </div>
        {error && (
          <p role="alert" className="ka-banner ka-banner--danger break-words">
            บันทึกไม่สำเร็จ: {error}
          </p>
        )}
        {row.chargedAmount === null && (
          <div className="ka-sf-hc-field">
            <label htmlFor={`${uid}-amount`} className="ka-sf-d-label">
              ยอดที่โอนคืน (บาท)
            </label>
            <input
              id={`${uid}-amount`}
              className="ka-input"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={amount}
              disabled={busy}
              onChange={(event) => setAmount(event.target.value)}
              {...invalid('amount')}
            />
            <p className="ka-sf-cap">ดูยอดที่ตัดไปจาก Omise</p>
            {problem('amount')}
          </div>
        )}
        <div className="ka-sf-hc-field">
          <label htmlFor={`${uid}-reference`} className="ka-sf-d-label">
            {card ? 'เลขอ้างอิงการคืนเงิน' : 'เลขอ้างอิงการโอน'}
          </label>
          <input
            id={`${uid}-reference`}
            className="ka-input"
            maxLength={120}
            value={reference}
            disabled={busy}
            onChange={(event) => setReference(event.target.value)}
            {...invalid('reference')}
          />
          {problem('reference')}
        </div>
        <div className="ka-sf-hc-field">
          <label htmlFor={`${uid}-date`} className="ka-sf-d-label">
            {card ? 'วันที่คืนเงิน' : 'วันที่โอนคืน'}
          </label>
          <DateField
            id={`${uid}-date`}
            label={card ? 'วันที่คืนเงิน' : 'วันที่โอนคืน'}
            value={date}
            max={todayLocalIso()}
            presets={DATE_PRESETS}
            disabled={busy}
            onChange={setDate}
            {...invalid('date')}
          />
          {problem('date')}
        </div>
      </div>
    </Modal>
  );
}
