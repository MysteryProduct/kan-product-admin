'use client';
import { useEffect, useId, useRef, useState } from 'react';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import type { DecideLatePaymentDto, StoreLatePayment } from '@/types/store-fulfillment';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDateTime } from '@/lib/date-format';
import ConfirmDialog from '@/components/ConfirmDialog';
import { formatBaht } from '../lib/sf-display';
import SfIcon from './sf-icon';

const storeFulfillmentModel = new StoreFulfillmentModel();
type Decision = DecideLatePaymentDto['decision'];

const WHY: Record<StoreLatePayment['why'], string> = {
  late: 'ลูกค้าจ่ายเงินหลังหมดเวลา',
  sold_out: 'ลูกค้าจ่ายทันเวลา แต่สินค้าหมด',
  time_unknown: 'ไม่ทราบเวลาที่ลูกค้าจ่าย',
};

/**
 * TASK-0423: an order paid after its time ran out. Staff send the goods or
 * return the money; the API settles it once, whoever presses first.
 */
export default function LatePaymentCard({
  storeOrderId,
  saleOrderCode,
  onDecided,
}: {
  storeOrderId: string;
  saleOrderCode: string;
  onDecided: (decision: Decision) => void;
}) {
  const noteId = useId();
  // undefined while it loads; null when there is nothing left to decide.
  const [payment, setPayment] = useState<StoreLatePayment | null>();
  const [loadError, setLoadError] = useState('');
  const [note, setNote] = useState('');
  const [confirming, setConfirming] = useState<Decision | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lands after a render; this stops a second press in the same moment.
  const inFlight = useRef(false);

  useEffect(() => {
    let current = true;
    storeFulfillmentModel
      .getLatePayment(storeOrderId)
      .then((found) => {
        if (current) setPayment(found);
      })
      .catch((err) => {
        if (current) setLoadError(getApiErrorMessage(err));
      });
    return () => {
      current = false;
    };
  }, [storeOrderId]);

  async function decide(decision: Decision) {
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setError(null);
    try {
      await storeFulfillmentModel.decideLatePayment(storeOrderId, {
        decision,
        note: decision === 'refund' ? note.trim() || undefined : undefined,
      });
      setConfirming(null);
      onDecided(decision);
    } catch (err) {
      setError(getApiErrorMessage(err));
      inFlight.current = false;
    } finally {
      setSaving(false);
    }
  }

  function ask(decision: Decision) {
    setError(null);
    setConfirming(decision);
  }

  const amount = payment ? formatBaht(payment.amount) : '';
  const byTransfer = payment?.paymentMethod === 'promptpay';
  const refunding = confirming === 'refund';

  return (
    <section className="ka-sf-card ka-sf-d-work">
      <div className="ka-sf-d-bar ka-sf-d-bar--warning">
        <SfIcon name="warn" />
        <h2>รอคุณตัดสินใจ{payment ? `: ${WHY[payment.why]}` : ''}</h2>
      </div>
      {loadError && (
        <p role="alert" className="ka-sf-d-cell ka-sf-error">
          {loadError}
        </p>
      )}
      {!loadError && payment === undefined && (
        <p role="status" className="ka-sf-d-cell ka-sf-cap">
          กำลังโหลดข้อมูลการชำระเงิน
        </p>
      )}
      {payment === null && (
        <p role="status" className="ka-sf-d-cell">
          คำสั่งซื้อนี้ไม่มีเงินที่รอการตัดสินใจแล้ว กรุณาโหลดหน้าใหม่
        </p>
      )}
      {payment && (
        <div className="ka-sf-d-cells">
          <div className="ka-sf-d-cell">
            <p className="ka-sf-d-cell__title">เงินที่ได้รับ</p>
            <p className="ka-sf-d-big ka-sf-num">{amount}</p>
            <dl className="ka-sf-d-stack">
              <div>
                <dt>เวลาที่ลูกค้าจ่าย</dt>
                <dd className="ka-sf-num">{formatThaiDateTime(payment.paidAt, 'ผู้ให้บริการไม่แจ้งเวลา')}</dd>
              </div>
              <div>
                <dt>ช่องทาง</dt>
                <dd>{byTransfer ? 'พร้อมเพย์' : 'บัตร'}</dd>
              </div>
            </dl>
          </div>
          <div className="ka-sf-d-cell ka-sf-d-cell--subtle">
            <p className="ka-sf-d-cell__title">เลือกได้อย่างใดอย่างหนึ่ง</p>
            <p className="ka-sf-d-v">สินค้าที่จองไว้กลับไปขายแล้ว ถ้าทำต่อ ระบบจองให้ใหม่ในราคาที่ลูกค้าจ่าย</p>
            <p className="ka-sf-cap">
              {byTransfer
                ? 'ถ้าคืนเงิน ลูกค้าแจ้งบัญชีที่หน้าติดตาม แล้วร้านโอนคืน'
                : 'ถ้าคืนเงิน ระบบคืนเข้าบัตรเดิมของลูกค้า'}
            </p>
          </div>
          <div className="ka-sf-d-cell ka-sf-d-decide">
            <div className="ka-sf-d-decide__buttons">
              <button type="button" className="ka-btn ka-btn--primary" onClick={() => ask('fulfil')}>
                ทำคำสั่งซื้อนี้ต่อ
              </button>
              <button type="button" className="ka-btn ka-btn--danger" onClick={() => ask('refund')}>
                คืนเงินเต็มจำนวน
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirming !== null}
        onCancel={() => setConfirming(null)}
        onConfirm={() => confirming && void decide(confirming)}
        closeOnConfirm={false}
        busy={saving}
        busyLabel="กำลังบันทึก…"
        error={error}
        title={refunding ? `ยืนยันคืนเงิน ${saleOrderCode}` : `ทำคำสั่งซื้อ ${saleOrderCode} ต่อ`}
        description=""
        message={
          refunding
            ? `คืนเงิน ${amount} และยกเลิกคำสั่งซื้อ`
            : `จองสินค้าใหม่และออกใบเสร็จ ${amount} คำสั่งซื้อเป็นชำระแล้ว`
        }
        confirmLabel={refunding ? 'คืนเงินและยกเลิก' : 'ทำคำสั่งซื้อต่อ'}
        cancelLabel="กลับไปตรวจ"
        tone={refunding ? 'danger' : 'neutral'}
        size="standard"
        className="ka-sf-d-confirm"
      >
        {refunding && (
          <div className="ka-sf-d-decide mt-3 flex flex-col">
            <p className="ka-sf-cap">ทำแล้วย้อนกลับไม่ได้</p>
            <label htmlFor={noteId} className="ka-sf-d-label">
              หมายเหตุถึงลูกค้า (ไม่บังคับ)
            </label>
            <textarea
              id={noteId}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={500}
              className="ka-textarea"
            />
          </div>
        )}
      </ConfirmDialog>
    </section>
  );
}
