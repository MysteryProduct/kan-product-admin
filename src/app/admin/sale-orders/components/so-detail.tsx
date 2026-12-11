'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useIsPhone } from '@/hooks/useMediaQuery';
import PaymentReceiptModel from '@/models/payment-receipt';
import type { PaymentReceipt } from '@/types/payment-receipt';
import type { SaleOrder } from '@/types/sale-order';
import { usePermissions } from '@/hooks/usePermissions';
import { usePageCrumb } from '@/lib/page-crumb';
import { formatThaiDate } from '@/lib/date-format';
import DocumentCode from '@/components/DocumentCode';
import RowMenu, { RowMenuItem } from '@/components/RowMenu';
import StatusBadge from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import DocumentHistoryPanel, { DocumentHistoryEntry } from '@/components/document-history/DocumentHistoryPanel';
import { actionStyle } from '@/components/document-history/history-entry';
import { loadErrorText } from '@/components/LoadErrorBanner';
import { VAT_TYPE_LABELS, type VatType } from '@/lib/vat';
import { useOrderActions } from '../hooks/useOrderActions';
import {
  allows,
  beforeVat,
  CUSTOM_STEPS,
  customStep,
  formatBaht,
  formatMoney,
  lineTotal,
  orderLines,
  paymentState,
  payable,
  soldFromReadyGoods,
  statusLabel,
  statusTone,
  typeLabel,
  variantText,
  vatAmount,
} from '../lib/so-display';
import CustomCancellation, { type CancellationState } from './custom-cancellation';
import CustomPayment, { type CustomPaymentInfo } from './custom-payment';
import ReturnDialog from './return-dialog';
import SaleOrderPrint, { type SalePrintFacts } from './so-print';

const paymentReceiptModel = new PaymentReceiptModel();
const BASE = '/admin/sale-orders';

interface Props {
  saleOrder: SaleOrder;
  /** Reloads the order after an action. */
  onChanged: () => void;
  /** Opens the return dialog on arrival (the list's "คืนสินค้า" links here). */
  openReturn?: boolean;
}

type StepState = 'done' | 'current' | 'todo';

function vatTypeText(order: SaleOrder): string {
  const rate = Number(order.vat_rate) || 0;
  if (order.vat_type === 'include') return `ราคารวม VAT ${rate}%`;
  if (order.vat_type === 'exclude') return `ราคาไม่รวม VAT · แยก ${rate}%`;
  return VAT_TYPE_LABELS[(order.vat_type ?? 'none') as VatType];
}

const PRINT_ICON = 'M7 9V3h10v6M7 17H5v-6h14v6h-2M7 14h10v7H7z';

export default function SaleOrderDetail({ saleOrder: order, onChanged, openReturn = false }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const { can } = usePermissions();
  const canApprove = can('sale_orders', 'approve');
  const canEdit = can('sale_orders', 'edit');
  const canDelete = can('sale_orders', 'delete');
  const canReject = can('sale_orders', 'reject');
  const canReceive = can('payment_receipts', 'add');
  const canReadReceipts = can('payment_receipts', 'view');

  const id = order.sale_order_id;
  const code = order.sale_order_code ?? order.sale_order_name;
  const status = order.sale_order_status;
  usePageCrumb({ back: { label: 'ใบสั่งขาย', href: BASE }, current: code });

  const [history, setHistory] = useState<DocumentHistoryEntry[]>([]);
  const [historyKey, setHistoryKey] = useState(0);
  const [receipts, setReceipts] = useState<PaymentReceipt[] | null>(null);
  const [receiptsError, setReceiptsError] = useState<string | null>(null);
  const [returning, setReturning] = useState(openReturn && canEdit && allows.return(order));

  const changed = useCallback(() => {
    setHistoryKey((key) => key + 1);
    onChanged();
  }, [onChanged]);
  // A cancellation changes what the custom payment block loaded for itself, so it is mounted again.
  const [customKey, setCustomKey] = useState(0);
  const cancellationChanged = useCallback(() => {
    setCustomKey((key) => key + 1);
    changed();
  }, [changed]);
  // Review F1: money received changes what a cancellation would refund and whether it needs an account.
  const [paymentKey, setPaymentKey] = useState(0);
  const paymentChanged = useCallback(() => {
    setPaymentKey((key) => key + 1);
    changed();
  }, [changed]);

  const actions = useOrderActions({
    onChanged: changed,
    onDeleted: () => router.push(BASE),
  });

  // Receipts, newest first, refunds included. Only an employee who may read receipts asks for them.
  useEffect(() => {
    if (!canReadReceipts) return;
    let active = true;
    paymentReceiptModel
      .getPaymentReceiptsBySaleOrder(id)
      .then((response) => {
        if (!active) return;
        setReceipts(response.data ?? []);
        setReceiptsError(null);
      })
      .catch((error: unknown) => {
        if (active) setReceiptsError(loadErrorText('ใบเสร็จรับเงิน', error));
      });
    return () => {
      active = false;
    };
  }, [id, canReadReceipts, status, historyKey]);

  // TASK-0411: the A4 sheet is built on load (fixed paper colours); the print button waits for its measured pages.
  const [sheetReady, setSheetReady] = useState(false);
  const markSheetReady = useCallback(() => setSheetReady(true), []);

  const lines = orderLines(order);
  const linesSum = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const shipping = Number(order.sale_order_shipping_fee) || 0;
  const received = receipts ? Math.round(receipts.reduce((sum, receipt) => sum + Number(receipt.amount_paid), 0) * 100) / 100 : undefined;
  const pay = paymentState(order, received);
  // What is owed is known without the receipts only where the status alone says it.
  const dueKnown = received !== undefined || status === 'pending' || status === 'approved' || status === 'returned';
  const refunded = receipts ? Math.abs(receipts.filter((receipt) => Number(receipt.amount_paid) < 0).reduce((sum, receipt) => sum + Number(receipt.amount_paid), 0)) : null;
  const returnedQty = lines.reduce((sum, line) => sum + Number(line.returned_qty ?? 0), 0);
  const soldQty = lines.reduce((sum, line) => sum + Number(line.sale_order_list_qty), 0);

  const approvedAt = history.find((entry) => entry.action === 'approved')?.created_at;
  const createdEntry = [...history].reverse().find((entry) => entry.action === 'created');
  const cancelEntry = history.find((entry) => entry.action === 'cancelled' || entry.action === 'rejected');
  const receiptCount = receipts?.filter((receipt) => Number(receipt.amount_paid) > 0).length;

  const readyGoods = soldFromReadyGoods(order);
  const steps: { label: string; state: StepState; note?: string }[] = (() => {
    const owes = status === 'approved' || status === 'partial' || (status === 'partially_returned' && pay.due > 0);
    const done = status === 'pending' ? 0 : owes ? 2 : 4;
    // Whether a partly returned order is settled is not known without its receipts: name no current step.
    const unknown = status === 'partially_returned' && !dueKnown;
    const notes = [
      order.create_date ? formatThaiDate(order.create_date) : undefined,
      approvedAt ? formatThaiDate(approvedAt) : undefined,
      received !== undefined && (status === 'partial' || ((status === 'approved' || status === 'partially_returned') && received > 0))
        ? `รับแล้ว ${pay.percent}%${receiptCount ? ` · ${receiptCount} ครั้ง` : ''}`
        : undefined,
      undefined,
    ];
    const labels = [readyGoods ? 'สร้างและกันสินค้า' : 'สร้างและจองสินค้า', readyGoods ? 'อนุมัติ' : 'อนุมัติ ตัดสต็อก', 'รับชำระ', 'ชำระครบ'];
    return labels.map((label, index) => ({
      label,
      state: index < done ? 'done' : index === done && !unknown ? 'current' : 'todo',
      note: index <= done ? notes[index] : undefined,
    }));
  })();

  const isCustom = order.sale_order_type === 'custom';
  const phone = useIsPhone();
  // TASK-0383: the top card the Custom blocks draw their work into, and what they report back.
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null);
  const [cancelState, setCancelState] = useState<CancellationState | null | undefined>(undefined);
  const [customInfo, setCustomInfo] = useState<CustomPaymentInfo | null>(null);
  const [openRequest, setOpenRequest] = useState(0);
  const canViewCancel = can('sale_orders', 'reject');
  // Q1: one piece of work at a time. A cancellation to decide or a transfer to record comes before a payment.
  const cancelKnown = !canViewCancel || cancelState !== undefined;
  const cancelWork = !!cancelState && (cancelState.pending || cancelState.refundDue);
  const held = !!cancelState?.pending;

  const primary: { label: string; busy?: string; onClick: () => void } | null =
    canApprove && allows.approve(order)
      ? { label: 'อนุมัติ', busy: 'กำลังอนุมัติ…', onClick: () => actions.request('approve', order) }
      : canReceive && !isCustom && allows.pay(order, received) && (dueKnown || status !== 'partially_returned')
        ? { label: 'รับชำระ', onClick: () => actions.request('pay', order) }
        : null;

  const editHref = canEdit && allows.edit(order) ? `${BASE}/${id}/edit` : null;
  const canReturn = canEdit && allows.return(order);
  const print = () => {
    if (sheetReady) window.print();
  };

  const moreItems: RowMenuItem[] = [];
  // Q2: filing a cancellation for the customer is a menu command that opens its form in a dialog.
  if (isCustom && canViewCancel && cancelState?.canRequest)
    moreItems.push({ label: 'บันทึกคำขอยกเลิกแทนลูกค้า', icon: 'cancel', tone: 'danger', onSelect: () => setOpenRequest((n) => n + 1) });
  if (canReject && allows.cancel(order)) moreItems.push({ label: 'ยกเลิกเอกสาร', icon: 'cancel', tone: 'danger', onSelect: () => actions.request('cancel', order) });
  if (canDelete && allows.remove(order)) moreItems.push({ label: 'ลบ', icon: 'delete', tone: 'danger', onSelect: () => actions.request('delete', order) });
  const moreWithPrint: RowMenuItem[] = [{ label: 'พิมพ์', icon: 'print', onSelect: print, disabled: !sheetReady }, ...moreItems];
  // Q3: the phone's bottom bar stays for an ordinary order with a main button; otherwise the header's ⋯ holds print.
  const phoneBar = !isCustom && !!(primary || canReturn || editHref);

  const closeReturn = () => {
    setReturning(false);
    if (openReturn) router.replace(pathname ?? `${BASE}/${id}`, { scroll: false });
  };

  const createdText = useMemo(() => {
    const date = order.create_date ? formatThaiDate(order.create_date) : '';
    // A system or deleted actor has no name, only an id: say nothing rather than show it.
    const actor = createdEntry?.actor_name;
    const by = actor && !/^[0-9a-f-]{32,}$/i.test(actor) ? ` โดย ${actor}` : '';
    const updated = order.update_date && order.update_date !== order.create_date ? ` · แก้ไขล่าสุด ${formatThaiDate(order.update_date)}` : '';
    // Main artboard: a Custom order names its request after who created it.
    const request = customInfo?.code ? ` · คำขอ ${customInfo.code}` : '';
    return `สร้าง ${date}${by}${updated}${request}`;
  }, [order.create_date, order.update_date, createdEntry, customInfo?.code]);

  const dueLabel = status === 'pending' ? 'ยอดที่ต้องชำระ' : !dueKnown || pay.due > 0 ? 'ยอดค้างรับ' : 'รับชำระครบแล้ว';
  const dueValue = status === 'pending' ? payable(order) : pay.due;

  const TILE_TONES = ['brand', 'info', 'warning', 'success'];
  const initials = (name: string) => Array.from(name.replace(/\s+/g, '')).slice(0, 2).join('');

  // D2: the Custom request's five steps; nothing is drawn until its status is read, or for one with no step.
  const customAt = isCustom ? customStep(customInfo?.status) : null;
  const customNote = (index: number) =>
    index !== customAt
      ? undefined
      : held
        ? 'หยุดรอผลคำขอยกเลิก'
        : index === 3 && customInfo && customInfo.outstanding <= 0
          ? 'ชำระครบแล้ว'
          : undefined;

  // R2 / review F6: a Custom order paid only its deposit says so, as on the artboard. Once more was received,
  // or the order was cancelled and refunded, the receipts' net total is shown as for any order. Without the
  // receipts, only a request before its balance step can have received the deposit alone.
  const depositOnly =
    !!customInfo &&
    customInfo.depositPaid &&
    customInfo.outstanding > 0 &&
    status !== 'cancelled' &&
    (received !== undefined ? Math.abs(received - customInfo.depositRequired) < 0.005 : customAt !== null && customAt < 3);

  // TASK-0411 R2: the sheet's facts are the screen's own values.
  const printFacts: SalePrintFacts = {
    vatText: vatTypeText(order),
    source: readyGoods ? 'สินค้าพร้อมขาย' : undefined,
    received:
      depositOnly && customInfo
        ? `${formatMoney(customInfo.depositRequired)} (มัดจำ)`
        : received !== undefined && status !== 'pending'
          ? formatMoney(received)
          : undefined,
    stock:
      !isCustom && !readyGoods && status !== 'pending' && status !== 'cancelled'
        ? `ตัดแล้ว${approvedAt ? ` ${formatThaiDate(approvedAt)}` : ''}`
        : undefined,
    creator: createdEntry?.actor_name && !/^[0-9a-f-]{32,}$/i.test(createdEntry.actor_name) ? createdEntry.actor_name : undefined,
    returns:
      status === 'partially_returned' || status === 'returned'
        ? { returned: returnedQty, sold: soldQty, refunded: refunded !== null && refunded > 0 ? refunded : null }
        : undefined,
    cancelled:
      status === 'cancelled'
        ? [cancelEntry?.reason && `เหตุผล: ${cancelEntry.reason}`, cancelEntry?.actor_name, cancelEntry && formatThaiDate(cancelEntry.created_at)]
            .filter(Boolean)
            .join(' · ')
        : undefined,
  };

  const stateText = (state: StepState) => (state === 'done' ? ' (เสร็จแล้ว)' : state === 'current' ? ' (ขั้นปัจจุบัน)' : '');
  const latestAction = history[0] ? actionStyle(history[0].action).label : null;
  const receiptTotal = receipts?.length;

  return (
    <div className="ka-page-body ka-so ka-so-print">
      <section className="ka-so-card ka-so-head" aria-labelledby="so-title">
        <div className="ka-so-dh">
          <div className="ka-so-dh__main">
            <div className="ka-so-dh__id">
              <span className="ka-so-dh__code"><DocumentCode code={order.sale_order_code} legacyCode={order.legacy_code} /></span>
              <StatusBadge tone={statusTone(status)}>{statusLabel(status)}</StatusBadge>
              <span className="ka-so-tag">{typeLabel(order.sale_order_type)}</span>
              {held && <StatusBadge tone="warning">มีคำขอยกเลิกรอพิจารณา</StatusBadge>}
            </div>
            <h1 id="so-title" className="ka-so-dh__name">{order.sale_order_name}</h1>
            <p className="ka-so-cap">{createdText}</p>
          </div>
          <div className="ka-so-dh__acts ka-so-noprint">
            <button
              type="button"
              className="ka-btn ka-btn--ghost ka-so-dh__print"
              onClick={print}
              disabled={!sheetReady}
              aria-busy={!sheetReady || undefined}
            >
              <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d={PRINT_ICON} />
              </svg>
              <span className="ka-so-dh__print-label">พิมพ์</span>
            </button>
            {editHref && <Link href={editHref} className="ka-btn">แก้ไข</Link>}
            {canReturn && (
              <button type="button" className="ka-btn" onClick={() => setReturning(true)}>
                <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
                </svg>
                คืนสินค้า
              </button>
            )}
            {moreItems.length > 0 && (
              <RowMenu label={`ตัวเลือกเพิ่มเติมของ ${code}`} items={moreItems} triggerClassName="ka-btn ka-btn--icon ka-so-more" />
            )}
          </div>
          {!phoneBar && (
            <div className="ka-so-dh__phone ka-so-noprint">
              <RowMenu label={`ตัวเลือกเพิ่มเติมของ ${code}`} items={moreWithPrint} triggerClassName="ka-btn ka-btn--icon ka-so-more" />
            </div>
          )}
        </div>
        <dl className="ka-so-facts">
          <div>
            <dt>รูปแบบ VAT</dt>
            <dd>{vatTypeText(order)}</dd>
          </div>
          <div className="ka-so-facts__wide">
            <dt>ที่อยู่จัดส่ง</dt>
            <dd className="ka-so-pre">{order.shipping_address_name || '—'}</dd>
          </div>
          <div className="ka-so-facts__wide">
            <dt>รายละเอียด</dt>
            <dd className="ka-so-pre">{order.sale_order_detail || '—'}</dd>
          </div>
          <div>
            <dt>ยอดสุทธิ</dt>
            <dd className="ka-so-facts__num">{formatBaht(payable(order))}</dd>
          </div>
          {depositOnly && customInfo ? (
            <div>
              <dt>รับชำระแล้ว</dt>
              <dd className="ka-so-facts__num ka-so-ok">{formatBaht(customInfo.depositRequired)} (มัดจำ)</dd>
            </div>
          ) : (
            received !== undefined && status !== 'pending' && (
              <div>
                <dt>รับชำระแล้ว</dt>
                <dd className="ka-so-facts__num ka-so-ok">{formatBaht(received)}</dd>
              </div>
            )
          )}
          {!isCustom && !readyGoods && status !== 'pending' && status !== 'cancelled' && (
            <div>
              <dt>ตัดสต็อก</dt>
              <dd className="ka-so-ok">ตัดแล้ว{approvedAt ? ` ${formatThaiDate(approvedAt)}` : ''}</dd>
            </div>
          )}
          {readyGoods && (
            <div>
              <dt>ที่มาสินค้า</dt>
              <dd>สินค้าพร้อมขาย</dd>
            </div>
          )}
          {order.legacy_code && (
            <div>
              <dt>เลขเดิม</dt>
              <dd>{order.legacy_code}</dd>
            </div>
          )}
        </dl>
      </section>

      {status === 'cancelled' && (
        <div className="ka-banner ka-banner--danger ka-so-cancelled" role="note">
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6 6l12 12" />
          </svg>
          <span>
            <strong>ใบสั่งขายนี้ถูกยกเลิก</strong>
            {cancelEntry?.reason && <span className="ka-so-cancelled__why">เหตุผล: {cancelEntry.reason}</span>}
            {cancelEntry && (
              <span className="ka-so-cancelled__why">
                {cancelEntry.actor_name ? `${cancelEntry.actor_name} · ` : ''}
                {formatThaiDate(cancelEntry.created_at)}
              </span>
            )}
          </span>
        </div>
      )}

      {(status === 'partially_returned' || status === 'returned') && (
        <div className="ka-banner ka-banner--info" role="note">
          <span>
            <strong>{status === 'returned' ? 'คืนสินค้าทั้งหมดแล้ว' : 'คืนสินค้าบางส่วนแล้ว'}</strong>{' '}
            คืน {returnedQty.toLocaleString('th-TH')} จาก {soldQty.toLocaleString('th-TH')} ชิ้น
            {refunded !== null && refunded > 0 && <> · คืนเงิน {formatBaht(refunded)}</>}
          </span>
        </div>
      )}

      {/* The Custom blocks draw their current work here (portals); it takes no room of its own. */}
      <div ref={setActionSlot} className="ka-so-slot" />

      {!isCustom && status !== 'cancelled' && (
        // R4: only an order with work to do gets the card; one with none (paid, returned, no permission) keeps its steps.
        <section
          className={`ka-so-card ka-so-now ka-so-noprint${primary ? '' : ' ka-so-now--steps'}`}
          aria-labelledby={primary ? 'so-due' : undefined}
          aria-label={primary ? undefined : 'ขั้นตอนใบสั่งขาย'}
        >
          {primary && (
          <div className="ka-so-now__due">
            <h2 id="so-due" className="ka-so-now__k">{dueLabel}</h2>
            <p className="ka-so-now__v">{dueKnown ? formatBaht(dueValue) : '—'}</p>
            {received !== undefined && status !== 'pending' ? (
              <>
                <div className="ka-so-meter2" data-tone={pay.tone} role="progressbar" aria-label="รับชำระแล้ว" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pay.percent}>
                  <i style={{ width: `${pay.percent}%` }} />
                </div>
                <p className="ka-so-cap">
                  รับแล้ว {formatBaht(pay.paid)} ({pay.percent}%) จาก {formatBaht(pay.total)}
                  {pay.tone === 'refund' ? ' หลังคืนสินค้า' : ''}
                  {receiptCount ? ` · ${receiptCount} ครั้ง` : ''}
                </p>
              </>
            ) : (
              <p className="ka-so-cap">
                {status === 'pending' ? 'ยังไม่เปิดรับชำระ ต้องอนุมัติใบสั่งขายก่อน' : canReadReceipts ? (receiptsError ?? 'กำลังโหลดยอดรับชำระ') : 'ยอดรับชำระดูได้เฉพาะผู้มีสิทธิ์ดูใบเสร็จรับเงิน'}
              </p>
            )}
          </div>
          )}
          <ol className="ka-so-bsteps" aria-label="ขั้นตอนใบสั่งขาย">
            {steps.map((step) => (
              <li key={step.label} data-state={step.state} aria-current={step.state === 'current' ? 'step' : undefined}>
                <span className="ka-so-bsteps__bar" aria-hidden="true" />
                <span className="ka-so-bsteps__t">
                  {step.label}
                  <span className="sr-only">{stateText(step.state)}</span>
                </span>
                {step.note && <span className="ka-so-st__n">{step.note}</span>}
              </li>
            ))}
          </ol>
          {primary && (
            <div className="ka-so-now__go">
              <button
                type="button"
                className="ka-btn ka-btn--primary"
                onClick={primary.onClick}
                disabled={actions.busy !== null}
                aria-busy={(primary.busy && actions.busy === 'approve') || undefined}
              >
                <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d={primary.label === 'อนุมัติ' ? 'm4.5 12.75 6 6 9-13.5' : 'M12 4.5v15m7.5-7.5h-15'} />
                </svg>
                {primary.busy && actions.busy === 'approve'
                  ? primary.busy
                  : `${primary.label}${primary.label === 'รับชำระ' && dueKnown && pay.due > 0 ? ` ${formatBaht(pay.due)}` : ''}`}
              </button>
            </div>
          )}
        </section>
      )}

      {isCustom && status !== 'cancelled' && customAt !== null && (
        <section className="ka-so-card ka-so-csteps ka-so-noprint" aria-labelledby="so-csteps">
          <h2 id="so-csteps" className="ka-so-csteps__sum">
            {customAt < CUSTOM_STEPS.length
              ? `ขั้นที่ ${customAt + 1} จาก ${CUSTOM_STEPS.length} · ${CUSTOM_STEPS[customAt]}`
              : 'ส่งครบทุกขั้นแล้ว'}
            {customNote(customAt) && (
              <>
                <span className="sr-only"> · </span>
                <span className="ka-so-csteps__hold">{customNote(customAt)}</span>
              </>
            )}
          </h2>
          <ol className="ka-so-csteps__list" aria-label="ขั้นตอนงาน Custom">
            {CUSTOM_STEPS.map((label, index) => {
              const state: StepState = index < customAt ? 'done' : index === customAt ? 'current' : 'todo';
              const note = customNote(index);
              return (
                <li key={label} data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
                  <i className="ka-so-st__dot" aria-hidden="true">{state === 'done' ? '✓' : index + 1}</i>
                  <span className="ka-so-st__text">
                    <span className="ka-so-st__t">
                      {label}
                      <span className="sr-only">{stateText(state)}</span>
                    </span>
                    {note && <span className="ka-so-st__n" data-tone={held ? 'warning' : undefined}>{note}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section className="ka-so-card ka-so-clip" aria-labelledby="so-items">
        <div className="ka-so-chd">
          <h2 id="so-items" className="ka-so-h2">รายการสินค้า</h2>
          <span className="ka-so-count ka-so-nowrap">{lines.length} รายการ · {soldQty.toLocaleString('th-TH')} ชิ้น</span>
        </div>
        {lines.length === 0 ? (
          <p className="ka-so-cp ka-so-cap">ไม่มีรายการสินค้า</p>
        ) : (
          <div className="ka-so-tw">
            <table className="ka-so-it">
              <caption className="sr-only">รายการสินค้าใน {code}</caption>
              <thead>
                <tr>
                  <th scope="col">สินค้า</th>
                  <th scope="col" className="ka-so-r">จำนวน</th>
                  <th scope="col" className="ka-so-r ka-so-it__ret-col">คืนแล้ว</th>
                  <th scope="col" className="ka-so-r">ราคา/หน่วย</th>
                  <th scope="col" className="ka-so-r">รวม (บาท)</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const variant = variantText(line);
                  const returned = Number(line.returned_qty ?? 0);
                  const qty = Number(line.sale_order_list_qty).toLocaleString('th-TH');
                  return (
                    <tr key={line.sale_order_list_id ?? `${line.product_name}-${index}`}>
                      <th scope="row" className="ka-so-it__namecell">
                        <span className="ka-so-it__prod">
                          <span className="ka-so-tone ka-so-it__tile" data-tone={TILE_TONES[index % TILE_TONES.length]} aria-hidden="true">{initials(line.product_name)}</span>
                          <span className="ka-so-it__name">
                            <b>{line.product_name}</b>
                            <span className="ka-so-it__sub">{[variant, returned > 0 ? `คืนแล้ว ${returned.toLocaleString('th-TH')}` : ''].filter(Boolean).join(' · ')}</span>
                          </span>
                        </span>
                      </th>
                      <td className="ka-so-r ka-so-it__money">{qty}</td>
                      <td className="ka-so-r ka-so-it__ret-col">{returned > 0 ? <span className="ka-so-it__ret">{returned.toLocaleString('th-TH')}</span> : '—'}</td>
                      <td className="ka-so-r ka-so-it__money">{formatMoney(Number(line.sale_order_list_price))}</td>
                      <td className="ka-so-r ka-so-it__sum">{formatMoney(lineTotal(line))}</td>
                      <td className="ka-so-it__phone">
                        <span>{qty} × {formatBaht(Number(line.sale_order_list_price))}</span>
                        <b>{formatBaht(lineTotal(line))}</b>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="ka-so-tot">
          <dl>
            {shipping > 0 && (
              <>
                <dt>ยอดสินค้า</dt>
                <dd>{formatMoney(linesSum)}</dd>
                <dt>ค่าจัดส่ง (รวมในราคาแล้ว)</dt>
                <dd>{formatMoney(shipping)}</dd>
              </>
            )}
            <dt>ยอดก่อน VAT</dt>
            <dd>{formatMoney(beforeVat(order))}</dd>
            <dt>{order.vat_type === 'include' ? `VAT ${Number(order.vat_rate) || 0}% (รวมในราคา)` : order.vat_type === 'exclude' ? `VAT ${Number(order.vat_rate) || 0}%` : 'VAT'}</dt>
            <dd>{order.vat_type === 'include' || order.vat_type === 'exclude' ? formatMoney(vatAmount(order)) : 'ไม่คิด'}</dd>
            <dt className="ka-so-tot__g">ยอดสุทธิ (บาท)</dt>
            <dd className="ka-so-tot__g">{formatMoney(payable(order))}</dd>
          </dl>
        </div>
      </section>

      {/* R6/R7: cards of one height in a row; on a phone each folds shut behind a line that says what it holds. */}
      <div className="ka-so-row ka-so-noprint">
        {isCustom && (
          <details className="ka-so-card ka-so-fold" open={!phone}>
            <summary>
              <h2 className="ka-so-h2">การรับชำระ Custom</h2>
              {customInfo && <span className="ka-so-cap">คงเหลือ {formatBaht(customInfo.outstanding)}</span>}
              <FoldChevron />
            </summary>
            <div className="ka-so-fold__body">
              <CustomPayment
                key={customKey}
                orderId={id}
                status={status}
                onSuccess={paymentChanged}
                titled={false}
                actionSlot={cancelKnown && !cancelWork ? actionSlot : null}
                held={held}
                onInfo={setCustomInfo}
              />
              <CustomCancellation
                orderId={id}
                onSuccess={cancellationChanged}
                actionSlot={actionSlot}
                onState={setCancelState}
                requestInDialog
                openRequest={openRequest}
                refresh={paymentKey}
              />
            </div>
          </details>
        )}

        {canReadReceipts && (
          <details className="ka-so-card ka-so-fold" open={!phone}>
            <summary>
              <h2 id="so-receipts" className="ka-so-h2">ใบเสร็จรับเงิน</h2>
              {receiptTotal !== undefined && <span className="ka-so-cap">{receiptTotal} ใบ</span>}
              <FoldChevron />
            </summary>
            <div className="ka-so-fold__body ka-so-fold__body--flush">
              {receiptsError && <p role="alert" className="ka-so-note ka-error">{receiptsError}</p>}
              {receipts && receipts.length === 0 && <p className="ka-so-note ka-so-cap">ยังไม่มีการรับชำระ</p>}
              {receipts?.map((receipt) => {
                const amount = Number(receipt.amount_paid);
                const refund = amount < 0;
                return (
                  <div key={receipt.payment_receipt_id} className="ka-so-rcp">
                    <span className="ka-so-tone ka-so-rcp__ic" data-tone={refund ? 'danger' : 'success'} aria-hidden="true">
                      <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" d={refund ? 'M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3' : 'M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z'} />
                      </svg>
                    </span>
                    <span className="ka-so-rcp__b">
                      <Link href={`/admin/payment-receipts/${receipt.payment_receipt_id}`}>
                        <DocumentCode code={receipt.payment_receipt_code} legacyCode={receipt.legacy_code} />
                      </Link>
                      <span className="ka-so-cap">
                        {formatThaiDate(receipt.payment_date)} · {refund ? 'คืนเงิน' : receipt.payment_method === 'bank' ? 'โอนผ่านธนาคาร' : 'เงินสด'}
                      </span>
                    </span>
                    <span className="ka-so-rcp__amt" data-refund={refund || undefined}>
                      {refund ? '−' : '+'}{formatBaht(Math.abs(amount))}
                    </span>
                  </div>
                );
              })}
            </div>
          </details>
        )}

        <details className="ka-so-card ka-so-fold" open={!phone}>
          <summary>
            <h2 id="so-history" className="ka-so-h2">ประวัติเอกสาร</h2>
            {latestAction && <span className="ka-so-cap">ล่าสุด: {latestAction}</span>}
            <FoldChevron />
          </summary>
          <div className="ka-so-fold__body">
            <DocumentHistoryPanel key={historyKey} endpoint={`/sale-order/${id}/history`} variant="timeline" limit={3} onEntries={setHistory} documentLabel={[order.sale_order_code, order.sale_order_name].filter(Boolean).join(' · ')} />
          </div>
        </details>
      </div>

      {/* Q3: on a phone an ordinary order keeps its bottom bar for the main button; print and ⋯ ride along. */}
      {phoneBar && (
        <div className="ka-so-bar ka-so-noprint">
          {canReturn && primary && (
            <button type="button" className="ka-btn" onClick={() => setReturning(true)}>คืนสินค้า</button>
          )}
          {primary ? (
            <button type="button" className="ka-btn ka-btn--primary" onClick={primary.onClick} disabled={actions.busy !== null}>
              {primary.label}
              {primary.label === 'รับชำระ' && dueKnown && pay.due > 0 ? ` ${formatBaht(pay.due)}` : ''}
            </button>
          ) : canReturn ? (
            <button type="button" className="ka-btn ka-btn--primary" onClick={() => setReturning(true)}>คืนสินค้า</button>
          ) : (
            editHref && <Link href={editHref} className="ka-btn ka-btn--primary">แก้ไข</Link>
          )}
          {primary && editHref && <Link href={editHref} className="ka-btn">แก้ไข</Link>}
          <RowMenu label={`ตัวเลือกเพิ่มเติมของ ${code}`} items={moreWithPrint} triggerClassName="ka-btn ka-btn--icon ka-so-more" />
        </div>
      )}

      {returning && (
        <ReturnDialog
          order={order}
          received={received}
          onClose={closeReturn}
          onReturned={(refund) => {
            const money = refund === undefined ? '' : ` คืนเงิน ${formatBaht(refund)}`;
            toast({ message: `บันทึกการคืนสินค้า ${code} แล้ว${money}`, tone: 'success' });
            closeReturn();
            changed();
          }}
        />
      )}
      {actions.dialogs}
      <SaleOrderPrint order={order} facts={printFacts} onReady={markSheetReady} />
    </div>
  );
}

function FoldChevron() {
  return (
    <svg className="ka-so-fold__chev" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
    </svg>
  );
}
