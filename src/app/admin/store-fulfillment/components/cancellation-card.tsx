'use client';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import {
  StoreCancellation,
  StoreCancellationStatus,
  StoreRefund,
  StoreRefundAccount,
  StoreRefundStatus,
} from '@/types/store-fulfillment';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDate } from '@/lib/date-format';
import { STORE_CANCELLATION_STATUS_TONE } from '@/lib/status-tones';
import StatusBadge from '@/components/StatusBadge';
import ConfirmDialog from '@/components/ConfirmDialog';
import DateField, { type DatePreset } from '@/components/DateField';
import { holdText, refundCopy } from '../lib/sf-display';
import SfFold from './sf-fold';
import SfIcon from './sf-icon';

const storeFulfillmentModel = new StoreFulfillmentModel();
const RECORD_DATE_PRESETS: DatePreset[] = [{ label: 'วันนี้', days: 0 }, { label: 'เมื่อวาน', days: -1 }];

const statusLabels: Record<StoreCancellationStatus, string> = {
  pending: 'รอพิจารณา',
  approved: 'อนุมัติยกเลิก',
  rejected: 'ไม่อนุมัติ',
};

// A refund is only ever "คืนเงินแล้ว" when the gateway confirmed it; an
// approval by itself never reads as money returned (TASK-0018 R10).
const refundLabels: Record<StoreRefundStatus, string> = {
  pending: 'รอผลจากผู้ให้บริการ',
  processing: 'กำลังส่งคำขอคืนเงิน',
  confirmed: 'คืนเงินสำเร็จ',
  failed: 'คืนเงินไม่สำเร็จ',
};

// A transfer waits for a person, not the provider: the customer's account
// first, then staff to send it (owner, TASK-0350 Q3).
function refundStateLabel(refund: StoreRefund): string {
  if (refund.reversalPending) return 'คืนเงินสำเร็จ รอกลับรายการในระบบ';
  if (refund.refundChannel === 'manual_transfer' && refund.status !== 'confirmed') {
    return refund.accountRequired ? 'รอลูกค้าแจ้งบัญชี' : 'รอโอนคืน';
  }
  return refundLabels[refund.status];
}

/**
 * The employee side of R10: decide a cancellation request, and follow the
 * refund that an approval starts.
 *
 * Fulfillment is held while a request is pending, so this is also what
 * unblocks an order - either by rejecting the request or by carrying the
 * cancellation through to a confirmed refund. TASK-0388: a pending request is
 * the order's work box (R5); approving it asks first (R6).
 */
export default function CancellationCard({
  cancellation,
  canEdit,
  onChanged,
  onDecided = onChanged,
  saleOrderCode = '',
  fulfillmentMethod = 'delivery',
  headingRef,
  fold = false,
}: {
  cancellation: StoreCancellation;
  canEdit: boolean;
  /** A refund on the card changed; read the order again. */
  onChanged: () => void;
  /** The request was approved or rejected; read the order again and land on the new card (R11). */
  onDecided?: () => void;
  saleOrderCode?: string;
  fulfillmentMethod?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  /** In the bottom row, folded shut on a phone (a rejected request, R9/R10). */
  fold?: boolean;
}) {
  if (cancellation.status === 'pending') {
    return (
      <CancellationDecision
        cancellation={cancellation}
        canEdit={canEdit}
        onDecided={onDecided}
        saleOrderCode={saleOrderCode}
        fulfillmentMethod={fulfillmentMethod}
        headingRef={headingRef}
      />
    );
  }

  const refund = cancellation.refund;
  const shippingRefunds = cancellation.shippingRefunds ?? [];
  // Nobody asked for this one: staff returned a payment that could not be settled (TASK-0423).
  const byStaff = cancellation.requestedBy === 'employee';
  const title = byStaff ? 'ร้านคืนเงินคำสั่งซื้อ' : 'คำขอยกเลิกจากลูกค้า';
  const account = cancellation.refundAccount ?? null;
  const badge = (
    <StatusBadge tone={STORE_CANCELLATION_STATUS_TONE[cancellation.status]}>
      {statusLabels[cancellation.status] ?? cancellation.status}
    </StatusBadge>
  );
  const body = (
    <>
      <dl className="ka-sf-dl">
        <div className="ka-sf-wide">
          <dt>{byStaff ? 'เหตุผล' : 'เหตุผลของลูกค้า'}</dt>
          <dd>{cancellation.reason}</dd>
        </div>
        {!byStaff && (
          <div>
            <dt>ยื่นคำขอเมื่อ</dt>
            <dd>{formatThaiDate(cancellation.createdAt)}</dd>
          </div>
        )}
        <div>
          <dt>{byStaff ? 'ตัดสินใจเมื่อ' : 'พิจารณาเมื่อ'}</dt>
          <dd>
            {cancellation.decidedAt
              ? formatThaiDate(cancellation.decidedAt)
              : '-'}
          </dd>
        </div>
        {cancellation.decisionNote && (
          <div className="ka-sf-wide">
            <dt>หมายเหตุการพิจารณา</dt>
            <dd>{cancellation.decisionNote}</dd>
          </div>
        )}
      </dl>

      {refund && (
        <RefundPanel
          title={
            shippingRefunds.length > 0
              ? // The order's own payment, which includes any shipping paid
                // at checkout - not goods alone.
                'การคืนเงินที่ชำระตอนสั่งซื้อ'
              : 'การคืนเงิน'
          }
          refund={refund}
          account={account}
          canEdit={canEdit}
          onChanged={onChanged}
        />
      )}
      {/* TASK-0037: shipping paid after the order is returned through its
          own charge, each followed on its own. */}
      {shippingRefunds.map((shippingRefund) => (
        <RefundPanel
          key={shippingRefund.refundId}
          title="การคืนค่าจัดส่งที่ชำระแยก"
          refund={shippingRefund}
          account={account}
          canEdit={canEdit}
          onChanged={onChanged}
        />
      ))}
    </>
  );

  if (fold) {
    return (
      <SfFold title={title} meta={badge} headingRef={headingRef}>
        {body}
      </SfFold>
    );
  }
  return (
    <section className="ka-sf-card ka-sf-card__pad ka-sf-d-card">
      <div className="ka-sf-row ka-sf-row--wrap ka-sf-row--between">
        <h2 ref={headingRef} tabIndex={-1} className="ka-sf-d-h2">
          {title}
        </h2>
        {badge}
      </div>
      {body}
    </section>
  );
}

/**
 * R5/R6: a pending request as the order's work box. Rejecting goes straight
 * through, as before; approving cancels the whole order and refunds it, so it
 * asks first, and the API is called once per confirmation.
 */
function CancellationDecision({
  cancellation,
  canEdit,
  onDecided,
  saleOrderCode,
  fulfillmentMethod,
  headingRef,
}: {
  cancellation: StoreCancellation;
  canEdit: boolean;
  onDecided: () => void;
  saleOrderCode: string;
  fulfillmentMethod: string;
  headingRef?: Ref<HTMLHeadingElement>;
}) {
  const noteId = useId();
  const [note, setNote] = useState('');
  const [rejecting, setRejecting] = useState(false);
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [approving, setApproving] = useState(false);
  const [approveError, setApproveError] = useState<string | null>(null);
  // Set once the API took the decision: the card is about to be read again and
  // replaced, and until then neither button may send a second one (review F4).
  const [decided, setDecided] = useState(false);
  // A failed decision puts focus back on the button that sent it once it is
  // enabled again, rather than leaving it on the page body (R11, A11). Ending
  // `busy` is the render that runs the effect.
  const refocus = useRef<'approve' | 'reject' | null>(null);
  const rejectButton = useRef<HTMLButtonElement>(null);
  // State updates land after a render, so a second click in the same moment
  // would still see the first one as not started; this does not wait.
  const inFlight = useRef(false);

  const hold = holdText(fulfillmentMethod);
  const copy = refundCopy(cancellation.refundPreview);
  const busy = rejecting || approving || decided;

  useEffect(() => {
    if (busy || !refocus.current) return;
    const target =
      refocus.current === 'reject'
        ? rejectButton.current
        : document.querySelector<HTMLButtonElement>('.ka-sf-d-confirm .ka-btn--danger');
    refocus.current = null;
    target?.focus();
  }, [busy]);

  async function decide(decision: 'approve' | 'reject') {
    if (inFlight.current) return;
    inFlight.current = true;
    const approve = decision === 'approve';
    if (approve) {
      setApproving(true);
      setApproveError(null);
    } else {
      setRejecting(true);
      setError('');
    }
    let done = false;
    try {
      await storeFulfillmentModel.decideCancellation(cancellation.requestId, {
        decision,
        note: note || undefined,
      });
      done = true;
      setDecided(true);
      if (approve) setConfirming(false);
      onDecided();
    } catch (err) {
      if (approve) setApproveError(getApiErrorMessage(err));
      else setError(getApiErrorMessage(err));
      refocus.current = decision;
    } finally {
      if (!done) inFlight.current = false;
      if (approve) setApproving(false);
      else setRejecting(false);
    }
  }

  return (
    <section className="ka-sf-card ka-sf-d-work ka-sf-d-cancel">
      <div className="ka-sf-d-bar ka-sf-d-bar--warning">
        <SfIcon name="warn" />
        <h2 ref={headingRef} tabIndex={-1}>
          รอคุณพิจารณา: ลูกค้าขอยกเลิกคำสั่งซื้อ
        </h2>
        <span className="ka-sf-d-bar__aside">{hold.held}</span>
      </div>
      <div className="ka-sf-d-cells">
        <div className="ka-sf-d-cell">
          <p className="ka-sf-d-cell__title">คำขอจากลูกค้า</p>
          <dl className="ka-sf-d-stack">
            <div>
              <dt>เหตุผลของลูกค้า</dt>
              <dd>{cancellation.reason}</dd>
            </div>
            <div>
              <dt>ยื่นคำขอเมื่อ</dt>
              <dd className="ka-sf-num">{formatThaiDate(cancellation.createdAt)}</dd>
            </div>
          </dl>
        </div>
        <div className="ka-sf-d-cell ka-sf-d-cell--subtle">
          <p className="ka-sf-d-cell__title">ถ้าอนุมัติ</p>
          <p className="ka-sf-d-v">{copy.ifApproved}</p>
          {copy.total && (
            <div>
              <p className="ka-sf-cap">ยอดคืน</p>
              <p className="ka-sf-d-big ka-sf-num">{copy.total}</p>
              {copy.split && (
                <p className="ka-sf-cap ka-sf-num">
                  ค่าสินค้าและค่าจัดส่งตอนสั่ง {copy.split.order}
                  <br />
                  ค่าจัดส่งที่ชำระแยก {copy.split.shipping}
                </p>
              )}
            </div>
          )}
          <p className="ka-sf-cap">{hold.ifRejected}</p>
        </div>
        {canEdit && (
          <form className="ka-sf-d-cell ka-sf-d-decide" onSubmit={(e) => e.preventDefault()}>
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
            <div className="ka-sf-d-decide__buttons">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setApproveError(null);
                  setConfirming(true);
                }}
                className="ka-btn ka-btn--danger"
              >
                อนุมัติยกเลิกและคืนเงินเต็มจำนวน
              </button>
              <button
                ref={rejectButton}
                type="button"
                disabled={busy}
                aria-busy={rejecting || undefined}
                onClick={() => void decide('reject')}
                className="ka-btn"
              >
                ไม่อนุมัติและปลดการพักส่ง
              </button>
            </div>
            {error && (
              <p role="alert" className="ka-sf-error">
                {error}
              </p>
            )}
          </form>
        )}
      </div>

      <ConfirmDialog
        isOpen={confirming}
        onCancel={() => setConfirming(false)}
        onConfirm={() => void decide('approve')}
        closeOnConfirm={false}
        busy={approving}
        busyLabel="กำลังอนุมัติ…"
        error={approveError}
        title={`ยืนยันอนุมัติยกเลิก ${saleOrderCode}`.trim()}
        description=""
        message="คำสั่งซื้อถูกยกเลิกทั้งใบทันที ย้อนกลับไม่ได้"
        confirmLabel="อนุมัติยกเลิกและคืนเงิน"
        cancelLabel="กลับไปตรวจ"
        tone="danger"
        size="standard"
        className="ka-sf-d-confirm"
      >
        <ul className="ka-sf-d-confirm__list">
          <li>
            {copy.confirmLine} ผลการคืนเงินแสดงในการ์ดคำขอยกเลิก
          </li>
          {note.trim() !== '' && <li>หมายเหตุที่กรอกไว้จะส่งถึงลูกค้า</li>}
        </ul>
      </ConfirmDialog>
    </section>
  );
}

/**
 * One refund: its state, and the action staff can take on it - retry through
 * the gateway, or record the transfer for money the gateway cannot return.
 * Since TASK-0037 an order can owe back more than one payment, each followed
 * here on its own.
 */
export function RefundPanel({
  title,
  refund,
  account,
  canEdit,
  onChanged,
  customOrder = false,
}: {
  title: string;
  refund: StoreRefund;
  account: StoreRefundAccount | null;
  canEdit: boolean;
  onChanged: () => void;
  /** A Custom order's return: the shop always transfers the refund itself (TASK-0217). */
  customOrder?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  // No amount here: the refund is the whole outstanding figure or it is not
  // recordable at all (R10 returns the full payment and does not deduct a
  // transfer fee), so the only thing a free-text field could add is a typo.
  const [transfer, setTransfer] = useState({
    reference: '',
    transferred_at: '',
  });

  async function run(action: () => Promise<unknown>) {
    setPending(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setPending(false);
    }
  }

  // Whether another attempt is worth offering is the API's call, not this
  // screen's: it covers a confirmed refund whose reversal is still outstanding,
  // and it hides the button only while an attempt genuinely holds its lease -
  // an attempt that died leaves a lease that has aged out, and this is the
  // only place staff can pick that up.
  const retryable = canEdit && refund.retryAvailable === true;
  // The refund's own stated account first, then the request's.
  const transferAccount = refund.refundAccount ?? account;
  const attemptInFlight = refund.status === 'processing' && !retryable;

  return (
    <div className="ka-sf-panel">
      <p className="font-semibold">
        {title} ·{' '}
        {refundStateLabel(refund)}
      </p>
      <p>
        ยอดที่ขอคืน {refund.amount.toLocaleString('th-TH')} บาท
        {refund.confirmedAmount !== null &&
          ` · คืนสำเร็จ ${refund.confirmedAmount.toLocaleString('th-TH')} บาท`}
      </p>
      {refund.gatewayRefundId && (
        <p className="ka-sf-cap">
          อ้างอิงผู้ให้บริการ {refund.gatewayRefundId}
        </p>
      )}
      {refund.failureReason && (
        <p className="ka-sf-error">
          {refund.reversalPending
            ? `กลับรายการไม่สำเร็จ: ${refund.failureReason}`
            : `สาเหตุล่าสุด: ${refund.failureReason}`}
        </p>
      )}
      {refund.reversalPending && (
        <p className="ka-sf-warn">
          เงินคืนให้ลูกค้าแล้ว เหลือคืนสต็อกและปิดคำสั่งซื้อในระบบ
        </p>
      )}
      <p className="ka-sf-cap">
        พยายามแล้ว {refund.attempts} ครั้ง
      </p>
      {/* The account stays on screen after the transfer is recorded: it is
          where the money went, which is exactly what anyone checking the
          refund afterwards needs to see. Only the prompt and the form
          belong to the moment before it. */}
      {refund.refundChannel === 'manual_transfer' && (
        <div className="ka-sf-form" style={{ gap: 8 }}>
          {refund.manualRefundRequired && (
            <p className="ka-sf-warn">
              {customOrder
                ? 'งานสั่งผลิตคืนเงินด้วยการโอนจากร้าน โอนแล้วบันทึกหลักฐานที่นี่'
                : 'ยอดนี้ชำระด้วยพร้อมเพย์ ผู้ให้บริการคืนเงินให้ไม่ได้ ต้องโอนคืนเข้าบัญชีลูกค้าแล้วบันทึกหลักฐานการโอนที่นี่'}
            </p>
          )}
          {refund.accountRequired && (
            <p className="ka-sf-warn">
              ลูกค้ายังไม่ได้แจ้งบัญชีรับเงินคืน ให้ลูกค้าแจ้งผ่านหน้าติดตามคำสั่งซื้อ
              แล้วจึงโอนและบันทึกหลักฐาน
            </p>
          )}
          {transferAccount && (
            <dl className="ka-sf-dl rounded-lg bg-[var(--bg-surface)] p-3">
              <div>
                <dt>ชื่อบัญชี</dt>
                <dd>{transferAccount.name ?? '-'}</dd>
              </div>
              <div>
                <dt>ธนาคาร</dt>
                <dd>{transferAccount.bank ?? '-'}</dd>
              </div>
              <div>
                <dt>เลขที่บัญชี</dt>
                <dd className="font-medium">{transferAccount.number ?? '-'}</dd>
              </div>
            </dl>
          )}
          {refund.manualRefundRequired && !refund.accountRequired && canEdit && (
            <>
              <input
                value={transfer.reference}
                onChange={(e) =>
                  setTransfer({ ...transfer, reference: e.target.value })
                }
                maxLength={120}
                placeholder="เลขอ้างอิงการโอน"
                className="ka-input"
              />
              <p>
                ยอดที่ต้องโอนคืน{' '}
                <span className="font-medium">
                  {refund.amount.toLocaleString('th-TH')} บาท
                </span>{' '}
                เต็มจำนวน ไม่หักค่าธรรมเนียม
              </p>
              <DateField
                label="วันที่โอนคืน"
                value={transfer.transferred_at}
                presets={RECORD_DATE_PRESETS}
                onChange={(value) =>
                  setTransfer({ ...transfer, transferred_at: value })
                }
              />
              <button
                type="button"
                disabled={
                  pending ||
                  !transfer.reference.trim() ||
                  !transfer.transferred_at
                }
                onClick={() =>
                  void run(() =>
                    storeFulfillmentModel.recordManualRefund(
                      refund.refundId,
                      {
                        reference: transfer.reference.trim(),
                        // The API re-derives this from the receipts and
                        // refuses anything else, so a stale figure is
                        // refused with the real one rather than recorded.
                        amount: refund.amount,
                        transferred_at: new Date(
                          transfer.transferred_at,
                        ).toISOString(),
                      },
                    ),
                  )
                }
                className="ka-btn ka-btn--primary"
              >
                บันทึกว่าโอนคืนแล้ว
              </button>
            </>
          )}
        </div>
      )}

      {refund.manualReference && (
        <p className="ka-sf-cap">
          โอนคืนแล้ว อ้างอิง {refund.manualReference}
          {refund.manualTransferredAt
            ? ` · ${formatThaiDate(refund.manualTransferredAt)}`
            : ''}
        </p>
      )}

      {attemptInFlight && (
        <p className="ka-sf-cap">
          กำลังดำเนินการอยู่ ลองใหม่ได้อีกครั้งหากยังไม่มีผลภายในสองนาที
        </p>
      )}
      {retryable && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            void run(() => storeFulfillmentModel.retryRefund(refund.refundId))
          }
          className="ka-btn ka-btn--primary self-start"
        >
          {refund.reversalPending
            ? 'ทำการกลับรายการต่อ'
            : 'ลองคืนเงินอีกครั้ง'}
        </button>
      )}
      {error && (
        <p role="alert" className="ka-sf-error">
          {error}
        </p>
      )}
    </div>
  );
}
