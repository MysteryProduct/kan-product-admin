'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import LoadErrorBanner from '@/components/LoadErrorBanner';
import Modal from '@/components/Modal';
import StatusBadge from '@/components/StatusBadge';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDateTime } from '@/lib/date-format';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import type { StoreAmountMismatch, StoreHeldCardRequest } from '@/types/store-fulfillment';
import { formatBaht } from '../lib/sf-display';
import ClosedMismatchList from './closed-mismatch-list';
import MismatchCloseDialog from './mismatch-close-dialog';
import MismatchRefundDialog from './mismatch-refund-dialog';
import SfIcon from './sf-icon';

const storeFulfillmentModel = new StoreFulfillmentModel();
const REASON_MAX = 500;

/** What both kinds of row share: which payment of which order. */
type PaymentRow = Pick<StoreHeldCardRequest, 'storeOrderId' | 'saleOrderCode' | 'scope' | 'orderStatus'>;

const code = (row: PaymentRow) => row.saleOrderCode ?? 'ไม่มีเลขใบสั่งขาย';

/** How long ago the payment started, in hours or days (the list is for staff, not a countdown). */
function age(createdAt: string, now: number): string {
  const hours = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 3_600_000));
  return hours < 48 ? `ค้าง ${hours} ชม.` : `ค้าง ${Math.floor(hours / 24)} วัน`;
}

/**
 * An API before TASK-0446 lists shipping rows only, without `scope`, `amount`, `searchKey` or
 * `orderStatus`: read those from the shipping fields, so this Admin can go out before that API (D8).
 */
export const fromOlderApi = (row: StoreHeldCardRequest): StoreHeldCardRequest =>
  row.scope
    ? row
    : {
        ...row,
        scope: 'shipping',
        amount: row.shippingAmount ?? 0,
        searchKey: row.shippingChargeId ?? '',
        orderStatus: null,
      };

/** Which payment the row is for, in words rather than colour (TASK-0446 D6). */
const scopeLabel = (row: PaymentRow) => (row.scope === 'order' ? 'ยอดคำสั่งซื้อ' : 'ค่าจัดส่ง');

/** An order that never got paid has no fulfilment page worth opening, so its code is plain text (D6). */
const linkable = (row: PaymentRow) =>
  row.scope === 'shipping' || (row.orderStatus !== 'expired' && row.orderStatus !== 'awaiting_payment');

/** The order's row closes with "the order does not change" unless the customer can still re-reserve (D7). */
const orderSettled = (row: StoreHeldCardRequest) =>
  row.scope === 'order' && row.orderStatus !== 'expired' && row.orderStatus !== 'awaiting_payment';

/** Why the request is held (TASK-0446 D7): what the search found first, then the order's status, then its age. */
export function reasonBadge(row: StoreHeldCardRequest) {
  if (row.reason === 'amount_mismatch') return <StatusBadge tone="danger">ยอดไม่ตรง</StatusBadge>;
  if (row.reason === 'refunded') return <StatusBadge tone="danger">คืนเงินแล้ว</StatusBadge>;
  if (row.reason === 'already_paid') return <StatusBadge tone="danger">ตัดเงินซ้ำ</StatusBadge>;
  if (row.reason === 'order_not_payable') {
    const text =
      row.orderStatus === 'cancelled'
        ? 'คำสั่งซื้อยกเลิกแล้ว'
        : row.orderStatus === 'paid' || row.orderStatus === 'awaiting_review'
          ? 'คำสั่งซื้อชำระแล้ว'
          : 'คำสั่งซื้อหมดเวลา';
    return <StatusBadge tone="warning">{text}</StatusBadge>;
  }
  if (row.reason === 'card_payments_off') return <StatusBadge tone="warning">ร้านปิดรับบัตร</StatusBadge>;
  return <StatusBadge tone="warning">ค้างเกิน 6 ชม.</StatusBadge>;
}

/** What staff do in Omise before closing, by what the system found (TASK-0436 review M2, M3; TASK-0446 D2). */
export function closeHint(row: StoreHeldCardRequest): string {
  if (row.reason === 'already_paid') {
    return 'คำสั่งซื้อนี้ได้รับชำระด้วยช่องทางอื่นแล้ว charge นี้จึงเป็นเงินที่ตัดซ้ำ คืนเงินเต็มจำนวนใน Omise ก่อนแล้วจึงปิด ระบบจะไม่ยอมปิดจนกว่าจะคืนครบ';
  }
  if (row.reason === 'amount_mismatch') {
    return 'ถ้า charge นี้ตัดเงินลูกค้าไปแล้ว ให้คืนเงินเต็มจำนวนใน Omise ก่อน ระบบจะไม่ยอมปิดจนกว่าจะคืนครบ';
  }
  if (row.reason === 'refunded') {
    const amount = row.scope === 'order' ? 'ยอดตรงกับยอดคำสั่งซื้อ' : 'ยอดเท่าค่าจัดส่ง';
    return `charge ${amount}นี้ถูกคืนเงินแล้ว ปิดได้เมื่อคืนครบเต็มจำนวน ถ้ายังคืนไม่ครบ ให้คืนส่วนที่เหลือใน Omise ก่อน`;
  }
  if (orderSettled(row)) {
    // The order no longer takes this payment: a charge found is a double charge
    // unless it is the one that paid the order, which closing links (D2, D10).
    return 'ค้นใน Omise dashboard ด้วยรหัสด้านบน คำสั่งซื้อนี้ไม่รอชำระแล้ว ถ้าพบ charge ที่ตัดเงินแล้วซึ่งไม่ใช่ charge ที่ชำระคำสั่งซื้อนี้ แปลว่าตัดเงินซ้ำ ให้คืนเงินเต็มจำนวนก่อน ระบบจะไม่ยอมปิดจนกว่าจะคืนครบ';
  }
  const amount = row.scope === 'order' ? `ยอด ${formatBaht(row.amount)}` : 'ยอดเท่าค่าจัดส่ง';
  return `ค้นใน Omise dashboard ด้วยรหัสด้านบน ถ้าพบ charge ${amount} ไม่ต้องคืนเงิน ระบบจะผูกเข้ากับคำสั่งซื้อให้เมื่อกดปุ่ม ถ้าพบ charge ยอดอื่นที่ตัดเงินแล้ว ให้คืนเงินเต็มจำนวนก่อน`;
}

/** What the customer and the system do once the request is closed. */
export function afterClose(row: StoreHeldCardRequest): string {
  if (row.scope === 'shipping') return 'หลังปิด ลูกค้าชำระค่าจัดส่งใหม่ได้ และระบบจะไม่ตรวจคำขอนี้อีก';
  if (orderSettled(row)) return 'หลังปิด คำสั่งซื้อไม่เปลี่ยน และระบบจะไม่ตรวจคำขอนี้อีก';
  if (row.orderStatus === 'awaiting_payment') return 'หลังปิด ลูกค้าชำระใหม่ได้ และระบบจะไม่ตรวจคำขอนี้อีก';
  return 'หลังปิด ลูกค้าเห็นว่าร้านปิดการชำระครั้งก่อนแล้ว และกันสินค้าใหม่ได้ ระบบจะไม่ตรวจคำขอนี้อีก';
}

/** The result line after a close, in the words of the row's payment (TASK-0446 D7). */
export function closedText(row: StoreHeldCardRequest): string {
  const head = `ปิดคำขอของ ${code(row)} แล้ว`;
  if (row.scope === 'shipping') return `${head} ลูกค้าชำระค่าจัดส่งใหม่ได้`;
  if (row.reason === 'already_paid') return `${head} คืนเงินที่ตัดซ้ำครบแล้ว คำสั่งซื้อไม่เปลี่ยน`;
  if (orderSettled(row)) return `${head} คำสั่งซื้อไม่เปลี่ยน`;
  if (row.orderStatus === 'awaiting_payment') return `${head} ลูกค้าชำระใหม่ได้`;
  return `${head} ลูกค้าเห็นว่าร้านปิดการชำระครั้งก่อนแล้ว และกันสินค้าใหม่ได้`;
}

/** What the last Omise search found, in words staff can check in the Omise dashboard. */
function lastCheck(row: StoreHeldCardRequest): string {
  if (row.providerCheck === 'already_paid') {
    return `พบ ${row.providerChargeId ?? 'charge'} ยอดตรง แต่คำสั่งซื้อชำระด้วยช่องทางอื่นแล้ว`;
  }
  if (row.providerCheck === 'amount_mismatch') {
    return `พบ ${row.providerChargeId ?? 'charge'} ยอดไม่ตรงกับ${scopeLabel(row)}`;
  }
  if (row.providerCheck === 'refunded') {
    return `พบ ${row.providerChargeId ?? 'charge'} ยอดตรงแต่ถูกคืนเงินแล้ว`;
  }
  if (row.providerCheck === 'not_found') return 'ไม่พบการชำระใน Omise';
  return 'ยังไม่ได้ตรวจ';
}

const checkedAt = (row: StoreHeldCardRequest) =>
  row.providerCheckedAt ? `ตรวจล่าสุด ${formatThaiDateTime(row.providerCheckedAt)}` : 'ระบบจะตรวจในรอบถัดไป';

/** What was taken in place of the amount owed (TASK-0492). */
export function mismatchTaken(row: StoreAmountMismatch): string {
  const by = row.method === 'card' ? 'บัตร' : 'พร้อมเพย์';
  const taken = row.chargedAmount === null ? '' : ` ${formatBaht(row.chargedAmount)}`;
  if (row.kind === 'duplicate') return `จ่ายด้วย${by}${taken} ซ้ำกับที่ชำระแล้ว`;
  return `จ่ายด้วย${by}${taken || ' ยอดอื่น'}`;
}

/**
 * Why the money goes back: another amount, a second payment of an order already paid (TASK-0486), or the order was
 * deleted as unpaid before it arrived (TASK-0493). An older API lists the first only.
 */
export function mismatchReason(row: StoreAmountMismatch): string {
  if (row.kind === 'duplicate') return 'ตัดเงินซ้ำ';
  return row.kind === 'order_purged' ? 'คำสั่งซื้อถูกลบแล้ว' : 'ยอดไม่ตรง';
}

/** Whether staff return it themselves; an API before TASK-0498 does not say, and takes PromptPay only. */
export const shopReturns = (row: StoreAmountMismatch): boolean => row.shopReturns ?? row.method === 'promptpay';

/** How such a payment closes: by itself for a card, by recording the transfer otherwise (D1). */
export function mismatchNext(row: StoreAmountMismatch): string {
  if (!shopReturns(row)) return 'คืนครบใน Omise แล้วระบบปิดให้เอง';
  return row.method === 'card'
    ? 'เกิน 365 วัน Omise คืนให้ไม่ได้แล้ว โอนคืนลูกค้าแทน'
    : 'โอนคืนลูกค้า แล้วบันทึกที่นี่';
}

type Notice = { tone: 'success' | 'info'; text: string } | null;

/**
 * TASK-0436, TASK-0446: card payments of a shipping charge or of an order's
 * own amount whose outcome the system cannot settle by itself. The customer
 * is told the outcome is unknown until staff close the request here; the API
 * searches Omise once more before it closes, and links the charge instead when
 * it finds one of the right amount it may link.
 * TASK-0492: payments that took another amount are listed after them, and so
 * is a second payment of an order already paid (TASK-0486).
 * TASK-0498: those closed without returning the money have a view of their own.
 */
export default function HeldCardRequestList({
  onOpen,
  canEdit,
  refreshKey = 0,
  onTotal,
  onChanged,
}: {
  onOpen: (storeOrderId: string) => void;
  /** Closing needs store_fulfillment edit (owner, Q2); viewers see the list only. */
  canEdit: boolean;
  refreshKey?: number;
  /** Told how many requests are held, for the number on the tab. */
  onTotal?: (total: number) => void;
  /** A request was closed or linked, so the order and the counts may have changed. */
  onChanged?: () => void;
}) {
  const phone = useIsPhone();
  const reasonId = useId();
  const reasonErrorId = useId();
  const [rows, setRows] = useState<StoreHeldCardRequest[] | null>(null);
  const [mismatches, setMismatches] = useState<StoreAmountMismatch[]>([]);
  const [closedRows, setClosedRows] = useState<StoreAmountMismatch[]>([]);
  const [view, setView] = useState<'open' | 'closed'>('open');
  const [giving, setGiving] = useState<StoreAmountMismatch | null>(null);
  const [refunding, setRefunding] = useState<StoreAmountMismatch | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reloads, setReloads] = useState(0);
  // Taken when the list arrives, so the ages read the same on every render.
  const [now, setNow] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const [current, setCurrent] = useState<StoreHeldCardRequest | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // State lands after a render; this stops a second press in the same moment.
  const inFlight = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // The row that opened the dialog is gone after a close, so focus moves to the result instead of the page body.
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  useEffect(() => {
    let active = true;
    Promise.all([
      storeFulfillmentModel.listHeldCardRequests(),
      storeFulfillmentModel.listAmountMismatches(),
      storeFulfillmentModel.listClosedMismatches(),
    ])
      .then(([listed, taken, closed]) => {
        if (!active) return;
        const next = listed.map(fromOlderApi);
        setRows(next);
        setMismatches(taken);
        setClosedRows(closed);
        setNow(Date.now());
        setLoadError('');
        onTotal?.(next.length + taken.length);
      })
      .catch((err) => {
        if (active) setLoadError(getApiErrorMessage(err));
      });
    return () => {
      active = false;
    };
    // `onTotal` only reports; a new function from the parent is no reason to read the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloads, refreshKey]);

  function open(row: StoreHeldCardRequest) {
    setCurrent(row);
    setReason('');
    setReasonError(false);
    setError(null);
    setCopied(false);
  }

  function dismiss() {
    if (!busy) setCurrent(null);
  }

  async function submit() {
    if (!current || inFlight.current) return;
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > REASON_MAX) {
      setReasonError(true);
      reasonRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { outcome } = await storeFulfillmentModel.closeHeldCardRequest(current.requestId, trimmed);
      const linkedText = `พบการชำระยอดตรงกับ${scopeLabel(current)}ของ ${code(current)} ใน Omise ระบบผูกเข้ากับคำสั่งซื้อแล้ว ไม่ต้องปิดคำขอ`;
      setNotice(
        outcome === 'linked' ? { tone: 'info', text: linkedText } : { tone: 'success', text: closedText(current) },
      );
      setCurrent(null);
      setReloads((count) => count + 1);
      onChanged?.();
    } catch (err) {
      // The API's 409 and 503 answers say what to do next (refund first, wait for the bank, try again).
      setError(getApiErrorMessage(err));
      // A 409 may mean the row changed meanwhile (closed elsewhere, taken over, marked again): read the list afresh.
      if (isAxiosError(err) && err.response?.status === 409) setReloads((count) => count + 1);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const closeButton = (row: StoreHeldCardRequest, full = false) =>
    canEdit ? (
      <button type="button" className={`ka-btn ${full ? 'ka-sf-hc-full' : ''}`} onClick={() => open(row)}>
        ตรวจและปิด
      </button>
    ) : null;

  const refundButton = (row: StoreAmountMismatch, full = false) =>
    canEdit && shopReturns(row) ? (
      <button type="button" className={`ka-btn ${full ? 'ka-sf-hc-full' : ''}`} onClick={() => setRefunding(row)}>
        บันทึกโอนคืน
      </button>
    ) : null;

  // An API before TASK-0498 sends no `shopReturns` and has no such command.
  const mismatchActions = (row: StoreAmountMismatch, full = false) =>
    canEdit && row.shopReturns ? (
      <span className={`ka-sf-hc-acts ${full ? 'ka-sf-hc-acts--full' : ''}`}>
        {refundButton(row, full)}
        <button type="button" className="ka-sf-open" onClick={() => setGiving(row)}>
          ติดต่อลูกค้าไม่ได้
        </button>
      </span>
    ) : (
      refundButton(row, full)
    );

  const total = rows ? rows.length + mismatches.length : 0;
  const showView = (next: 'open' | 'closed') => {
    setView(next);
    setNotice(null);
  };

  const codeLink = (row: PaymentRow) =>
    linkable(row) ? (
      <button type="button" className="ka-sf-open ka-sf-hc-code" onClick={() => onOpen(row.storeOrderId)}>
        {code(row)}
      </button>
    ) : (
      <span className="ka-sf-hc-code ka-sf-hc-plain">{code(row)}</span>
    );

  return (
    <div className="ka-sf-hc">
      {rows && !loadError && (
        <div className="ka-sf-hc-views">
          <div className="ka-seg" role="group" aria-label="รายการที่แสดง">
            <button type="button" aria-pressed={view === 'open'} onClick={() => showView('open')}>
              ค้างอยู่ {total}
            </button>
            <button type="button" aria-pressed={view === 'closed'} onClick={() => showView('closed')}>
              ปิดโดยไม่คืนเงิน {closedRows.length}
            </button>
          </div>
        </div>
      )}
      <div className="ka-sf-hc-intro">
        {view === 'open' ? (
          <>
            <p>บัตรที่ยังไม่ทราบผล และเงินที่ต้องคืนลูกค้าเพราะจ่ายไม่ตรงยอด จ่ายซ้ำ หรือคำสั่งซื้อถูกลบแล้ว</p>
            <p className="ka-sf-cap">
              ระบบค้นใน Omise ให้ทุกชั่วโมง ถ้าพบการชำระยอดตรงที่ผูกได้ ระบบผูกให้เองและรายการจะหายไป
            </p>
          </>
        ) : (
          <p>ร้านยังไม่ได้คืนเงินรายการเหล่านี้ ถ้าลูกค้าติดต่อมา ให้โอนคืนแล้วบันทึกที่นี่</p>
        )}
      </div>
      {notice && (
        <p ref={noticeRef} tabIndex={-1} role="status" className={`ka-banner ka-banner--${notice.tone} ka-sf-hc-notice`}>
          {notice.text}
        </p>
      )}
      <LoadErrorBanner
        message={loadError ? `โหลดรายการไม่สำเร็จ: ${loadError}` : null}
        onRetry={() => setReloads((count) => count + 1)}
        className="m-4"
      />
      {!rows && !loadError && (
        <div className="ka-sf-hc-skel" role="status" aria-label="กำลังโหลดรายการ">
          <span className="ka-skel ka-skel--title" />
          <span className="ka-skel" />
          <span className="ka-skel" />
        </div>
      )}
      {rows && !loadError && view === 'closed' && (
        <ClosedMismatchList rows={closedRows} codeLink={codeLink} refundButton={refundButton} canEdit={canEdit} />
      )}
      {rows && !loadError && view === 'open' && total === 0 && (
        <div className="ka-sf-empty">
          <span className="ka-sf-empty__icon">
            <SfIcon name="check" />
          </span>
          <h3>ไม่มีการชำระที่ค้าง</h3>
          <p className="ka-sf-sub">ไม่มีบัตรที่รอผล และไม่มีเงินที่ต้องคืนลูกค้า</p>
        </div>
      )}
      {rows && !loadError && view === 'open' && total > 0 && (
        <>
          <table className="ka-sf-hc-table">
            <thead>
              <tr>
                <th scope="col">คำสั่งซื้อ / เริ่มชำระ</th>
                <th scope="col">ชำระ</th>
                <th scope="col" className="ka-sf-hc-num">
                  ยอด (บาท)
                </th>
                <th scope="col">สาเหตุที่ค้าง</th>
                <th scope="col" className="ka-sf-hc-wrap">
                  ผลตรวจกับ Omise ล่าสุด
                </th>
                {canEdit && (
                  <th scope="col" className="ka-sf-hc-num">
                    ทำรายการ
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.requestId}>
                  <td>
                    {codeLink(row)}
                    <span className="ka-sf-cap ka-sf-hc-when">
                      <span>{formatThaiDateTime(row.createdAt)}</span> <span>· {age(row.createdAt, now)}</span>
                    </span>
                  </td>
                  <td className="ka-sf-hc-scope">{scopeLabel(row)}</td>
                  <td className="ka-sf-hc-num ka-sf-num">{formatBaht(row.amount).slice(1)}</td>
                  <td>{reasonBadge(row)}</td>
                  <td>
                    <span className="ka-sf-hc-check">{lastCheck(row)}</span>
                    <span className="ka-sf-cap">{checkedAt(row)}</span>
                  </td>
                  {canEdit && <td className="ka-sf-hc-num">{closeButton(row)}</td>}
                </tr>
              ))}
              {mismatches.map((row) => (
                <tr key={row.attemptId}>
                  <td>
                    {codeLink(row)}
                    <span className="ka-sf-cap ka-sf-hc-when">
                      <span>{formatThaiDateTime(row.createdAt)}</span> <span>· {age(row.createdAt, now)}</span>
                    </span>
                  </td>
                  <td className="ka-sf-hc-scope">{scopeLabel(row)}</td>
                  <td className="ka-sf-hc-num ka-sf-num">{formatBaht(row.amount).slice(1)}</td>
                  <td>
                    <StatusBadge tone="danger">{mismatchReason(row)}</StatusBadge>
                  </td>
                  <td>
                    <span className="ka-sf-hc-check">{mismatchTaken(row)}</span>
                    <span className="ka-sf-cap">{mismatchNext(row)}</span>
                  </td>
                  {canEdit && <td className="ka-sf-hc-num">{mismatchActions(row)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="ka-sf-hc-cards">
            {rows.map((row) => (
              <li key={row.requestId} className="ka-sf-rowcard">
                <div className="ka-sf-row ka-sf-row--between">
                  {codeLink(row)}
                  {reasonBadge(row)}
                </div>
                <div>
                  <p>
                    <span className="font-semibold">{scopeLabel(row)}</span>{' '}
                    <span className="ka-sf-num ka-sf-hc-nowrap">{formatBaht(row.amount)}</span>
                  </p>
                  <p className="ka-sf-cap">
                    <span className="ka-sf-hc-nowrap">เริ่มชำระ {formatThaiDateTime(row.createdAt)}</span>{' '}
                    <span className="ka-sf-hc-nowrap">· {age(row.createdAt, now)}</span>
                  </p>
                </div>
                <div>
                  <p>{lastCheck(row)}</p>
                  <p className="ka-sf-cap ka-sf-hc-nowrap">{checkedAt(row)}</p>
                </div>
                {closeButton(row, true)}
              </li>
            ))}
            {mismatches.map((row) => (
              <li key={row.attemptId} className="ka-sf-rowcard">
                <div className="ka-sf-row ka-sf-row--between">
                  {codeLink(row)}
                  <StatusBadge tone="danger">{mismatchReason(row)}</StatusBadge>
                </div>
                <div>
                  <p>
                    <span className="font-semibold">{scopeLabel(row)}</span>{' '}
                    <span className="ka-sf-num ka-sf-hc-nowrap">{formatBaht(row.amount)}</span>
                  </p>
                  <p className="ka-sf-cap">
                    <span className="ka-sf-hc-nowrap">เริ่มชำระ {formatThaiDateTime(row.createdAt)}</span>{' '}
                    <span className="ka-sf-hc-nowrap">· {age(row.createdAt, now)}</span>
                  </p>
                </div>
                <div>
                  <p>{mismatchTaken(row)}</p>
                  <p className="ka-sf-cap">{mismatchNext(row)}</p>
                </div>
                {mismatchActions(row, true)}
              </li>
            ))}
          </ul>
        </>
      )}

      {giving && (
        <MismatchCloseDialog
          row={giving}
          age={age(giving.createdAt, now)}
          phone={phone}
          onClose={() => setGiving(null)}
          onClosed={() => {
            setNotice({
              tone: 'success',
              text: `ปิดรายการของ ${code(giving)} โดยไม่คืนเงินแล้ว ดูย้อนหลังได้ที่ ปิดโดยไม่คืนเงิน`,
            });
            setGiving(null);
            setReloads((count) => count + 1);
            onChanged?.();
          }}
          onStale={() => setReloads((count) => count + 1)}
        />
      )}
      {refunding && (
        <MismatchRefundDialog
          row={refunding}
          phone={phone}
          onClose={() => setRefunding(null)}
          onRecorded={() => {
            setNotice({ tone: 'success', text: `บันทึกการโอนคืนของ ${code(refunding)} แล้ว` });
            setRefunding(null);
            setReloads((count) => count + 1);
            onChanged?.();
          }}
          onStale={() => setReloads((count) => count + 1)}
        />
      )}
      <Modal
        isOpen={current !== null}
        onClose={dismiss}
        closeOnBackdrop={!busy}
        closeOnEscape={!busy}
        title={current?.scope === 'order' ? 'ปิดคำขอชำระคำสั่งซื้อด้วยบัตร' : 'ปิดคำขอชำระค่าจัดส่งด้วยบัตร'}
        size="standard"
        placement={phone ? 'sheet' : 'center'}
        className="ka-sf-hc-modal"
        footer={
          <>
            <button type="button" className="ka-btn min-h-11" onClick={dismiss} disabled={busy}>
              ยกเลิก
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--primary min-h-11"
              onClick={() => void submit()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? 'กำลังตรวจกับ Omise…' : 'ตรวจกับ Omise แล้วปิดคำขอ'}
            </button>
          </>
        }
      >
        {current && (
          <div className="ka-sf-hc-body">
            <dl className="ka-sf-hc-facts">
              <dt>คำสั่งซื้อ</dt>
              <dd className="font-semibold">{code(current)}</dd>
              <dt>{scopeLabel(current)}</dt>
              <dd className="ka-sf-num">{formatBaht(current.amount)}</dd>
              <dt>เริ่มชำระ</dt>
              <dd>
                {formatThaiDateTime(current.createdAt)} ({age(current.createdAt, now)})
              </dd>
              <dt>ผลตรวจล่าสุด</dt>
              <dd>{lastCheck(current)}</dd>
              {/* The charge carries this id in its metadata, the order's or the shipping charge's; the sale-order code is not there (review M3). */}
              <dt className="ka-sf-hc-wide">ค้นใน Omise ด้วย</dt>
              <dd className="ka-sf-hc-search ka-sf-hc-wide">
                <code>{current.searchKey}</code>
                <button
                  type="button"
                  className="ka-sf-open"
                  onClick={() => {
                    // Says copied only once the browser has; a refused write leaves the id on screen to select by hand.
                    navigator.clipboard
                      ?.writeText(current.searchKey)
                      .then(() => setCopied(true))
                      .catch(() => setCopied(false));
                  }}
                >
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                </button>
              </dd>
            </dl>
            <div className="ka-sf-hc-explain">
              <p>เมื่อกดปุ่ม ระบบจะค้นใน Omise อีกครั้ง แล้วปิดคำขอเฉพาะเมื่อไม่มีการตัดเงินค้างอยู่</p>
              <p className="ka-sf-cap">{closeHint(current)}</p>
              <p className="ka-sf-cap">{afterClose(current)}</p>
            </div>
            {error && (
              <p role="alert" className="ka-banner ka-banner--danger break-words">
                ปิดไม่ได้: {error}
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
                placeholder={
                  current.reason === 'already_paid'
                    ? 'เช่น คืนเงินเต็มจำนวนใน Omise แล้ว'
                    : 'เช่น ตรวจใน Omise dashboard แล้ว ไม่พบการตัดเงิน'
                }
                aria-invalid={reasonError || undefined}
                aria-describedby={reasonError ? reasonErrorId : undefined}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (reasonError && event.target.value.trim()) setReasonError(false);
                }}
              />
              {reasonError && (
                <p id={reasonErrorId} className="ka-sf-error">
                  กรุณาระบุเหตุผล (ไม่เกิน {REASON_MAX} ตัวอักษร)
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
