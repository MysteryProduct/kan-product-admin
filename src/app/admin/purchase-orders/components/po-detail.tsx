'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Cookies from 'js-cookie';
import axiosInstance from '@/lib/axios';
import PurchaseOrderModel from '@/models/purchase-order';
import type { PurchaseOrder } from '@/types/purchase-order';
import { usePermissions } from '@/hooks/usePermissions';
import { useIsPhone } from '@/hooks/useMediaQuery';
import useVatRate from '@/hooks/useVatRate';
import { usePageCrumb } from '@/lib/page-crumb';
import { formatThaiDate } from '@/lib/date-format';
import { getApiErrorMessage } from '@/lib/api-error';
import CancellationDialog from '@/components/CancellationDialog';
import ConfirmDialog from '@/components/ConfirmDialog';
import RowMenu, { RowMenuItem } from '@/components/RowMenu';
import StatusBadge from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import DocumentHistoryPanel, { DocumentHistoryEntry } from '@/components/document-history/DocumentHistoryPanel';
import { actionStyle } from '@/components/document-history/history-entry';
import { revealAndFocus } from '../../sale-orders/lib/so-display';
import {
  deletable,
  formatBaht,
  formatMoney,
  hasBalances,
  lineReceipt,
  lineTotal,
  orderLines,
  orderSteps,
  orderVatRate,
  orderVatSummary,
  orderWork,
  receiveHref,
  receiveNote,
  receivePercent,
  receiveProgress,
  statusLabel,
  statusTone,
  stepLine,
  vatTypeText,
  workButtons,
} from '../lib/po-display';
import PurchaseOrderPrint from './po-print';

const purchaseOrderModel = new PurchaseOrderModel();
const BASE = '/admin/purchase-orders';

interface PurchaseOrderDetailProps {
  purchaseOrder: PurchaseOrder;
  /** Reloads the order after it was approved, submitted or cancelled. */
  onChanged: () => void;
}

/** Where focus goes once the page has the result of an action (R9). */
type FocusNext = 'submitted' | 'approved' | 'rejected' | 'submit-failed' | 'approve-failed' | null;

const STEP_STATE_TEXT = { done: ' (เสร็จแล้ว)', current: ' (ขั้นปัจจุบัน)', todo: ' (ยังไม่ถึง)' } as const;

export default function PurchaseOrderDetail({ purchaseOrder: order, onChanged }: PurchaseOrderDetailProps) {
  const router = useRouter();
  const toast = useToast();
  const settingsRate = useVatRate();
  const phone = useIsPhone();
  const { can } = usePermissions();
  const canApprove = can('purchase_orders', 'approve');
  const canEdit = can('purchase_orders', 'edit');
  const canDelete = can('purchase_orders', 'delete');
  const canReject = can('purchase_orders', 'reject');
  const canAdd = can('purchase_orders', 'add');
  const canReceive = can('purchase_receipt', 'add');

  const [confirmApprove, setConfirmApprove] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'submit' | 'delete' | null>(null);
  const [history, setHistory] = useState<DocumentHistoryEntry[]>([]);
  const [historyKey, setHistoryKey] = useState(0);

  const title = useRef<HTMLHeadingElement>(null);
  const workHeading = useRef<HTMLHeadingElement>(null);
  const cancelNote = useRef<HTMLDivElement>(null);
  const submitButton = useRef<HTMLButtonElement>(null);
  const approveButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<FocusNext>(null);

  const id = order.purchase_order_id;
  const code = order.purchase_order_code;
  const status = order.purchase_order_status;
  usePageCrumb({ back: { label: 'ใบสั่งซื้อ', href: BASE }, current: code });

  const lines = orderLines(order);
  const vatRate = orderVatRate(order, settingsRate);
  const vat = orderVatSummary(order, vatRate);
  const supplierName = order.supplier?.supplier_name ?? '-';

  // Received so far = ordered minus what is still to receive, once the order has been approved.
  const receiving = status === 'active' || status === 'partial' || status === 'completed';
  const hasBalance = receiving && hasBalances(lines);
  const progress = receiving ? receiveProgress(lines) : null;

  const approvedAt = history.find((entry) => entry.action === 'approved')?.created_at;
  const cancelEntry = history.find((entry) => entry.action === 'cancelled' || entry.action === 'rejected');
  const latestAction = history[0] ? actionStyle(history[0].action).label : null;

  // TASK-0412 R2: the sheet prints the screen's cancelled note.
  const printCancelled =
    status === 'inactive'
      ? [cancelEntry?.reason && `เหตุผล: ${cancelEntry.reason}`, cancelEntry?.actor_name, cancelEntry && formatThaiDate(cancelEntry.created_at)]
        .filter(Boolean)
        .join(' · ')
    : undefined;

  const work = orderWork(status);
  const steps = orderSteps(status, {
    created: order.purchase_date ? formatThaiDate(order.purchase_date) : undefined,
    approved: approvedAt ? formatThaiDate(approvedAt) : undefined,
  });
  const actions = workButtons(status, { edit: canEdit, approve: canApprove, receive: canReceive });

  // TASK-0412: the A4 sheet is built on load (fixed paper colours); printing waits for its measured pages.
  const [sheetReady, setSheetReady] = useState(false);
  const markSheetReady = useCallback(() => setSheetReady(true), []);

  // R9: once the reloaded order shows the result, focus lands on it, never on the body. A heading in a
  // closed fold opens it first (TASK-0383 F3); without a work card the title takes focus.
  useEffect(() => {
    const next = focusNext.current;
    if ((next === 'submitted' && status === 'pending') || (next === 'approved' && status === 'active')) {
      focusNext.current = null;
      revealAndFocus(workHeading.current ?? title.current);
    } else if (next === 'rejected' && status === 'inactive') {
      focusNext.current = null;
      revealAndFocus(cancelNote.current ?? title.current);
    } else if (next === 'submit-failed' && busy === null) {
      focusNext.current = null;
      submitButton.current?.focus();
    } else if (next === 'approve-failed' && busy === null) {
      focusNext.current = null;
      approveButton.current?.focus();
    }
  }, [status, busy]);

  const changed = () => {
    setHistoryKey((key) => key + 1);
    onChanged();
  };

  const approve = async () => {
    setConfirmApprove(false);
    setBusy('approve');
    try {
      const user = Cookies.get('user') ? JSON.parse(Cookies.get('user') as string) : null;
      if (!user) throw new Error('ไม่พบข้อมูลผู้ใช้ กรุณาเข้าสู่ระบบใหม่');
      await purchaseOrderModel.approvePurchaseOrder(id, user.employee_id);
      toast({ message: `อนุมัติใบสั่งซื้อ ${code} แล้ว`, tone: 'success' });
      focusNext.current = 'approved';
      changed();
    } catch (error) {
      toast({ message: `อนุมัติ ${code} ไม่สำเร็จ ${getApiErrorMessage(error)}`, tone: 'danger' });
      focusNext.current = 'approve-failed';
    } finally {
      setBusy(null);
    }
  };

  // A draft goes to the approval queue; approving it is a separate step.
  const submit = async () => {
    setBusy('submit');
    try {
      await purchaseOrderModel.submitPurchaseOrder(id);
      toast({ message: `ส่ง ${code} เข้ารออนุมัติแล้ว`, tone: 'success' });
      focusNext.current = 'submitted';
      changed();
    } catch (error) {
      toast({ message: `ส่งอนุมัติไม่สำเร็จ ${getApiErrorMessage(error)}`, tone: 'danger' });
      focusNext.current = 'submit-failed';
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    setBusy('delete');
    try {
      await purchaseOrderModel.deletePurchaseOrder(id);
      toast({ message: `ลบใบสั่งซื้อ ${code} แล้ว`, tone: 'success' });
      router.push(BASE);
    } catch (error) {
      toast({ message: `ลบ ${code} ไม่สำเร็จ ${getApiErrorMessage(error)}`, tone: 'danger' });
      setBusy(null);
    }
  };

  const more: RowMenuItem[] = [];
  if (canReject && (status === 'pending' || status === 'active')) more.push({ label: 'ยกเลิกใบสั่งซื้อ', icon: 'cancel', tone: 'danger', onSelect: () => setRejecting(true) });
  if (canDelete && deletable(status)) more.push({ label: 'ลบ', icon: 'delete', tone: 'danger', onSelect: () => setConfirmDelete(true) });

  const finished = status === 'completed' || status === 'inactive';
  const headActs = finished || more.length > 0;

  // The work card's buttons, in the order a wide screen reads them; a phone stacks the main one first (R8).
  const buttons: ReactNode[] = actions.map((action) => {
    if (action === 'edit') {
      return (
        <Link key="edit" href={`${BASE}/${id}/edit`} className="ka-btn">
          แก้ไข
        </Link>
      );
    }
    if (action === 'submit') {
      return (
        <button
          key="submit"
          ref={submitButton}
          type="button"
          className="ka-btn ka-btn--primary ka-po-d-now__main-btn"
          onClick={() => void submit()}
          disabled={busy !== null}
          aria-busy={busy === 'submit' || undefined}
        >
          {busy === 'submit' ? 'กำลังส่ง…' : 'ส่งอนุมัติ'}
        </button>
      );
    }
    if (action === 'approve') {
      return (
        <button
          key="approve"
          ref={approveButton}
          type="button"
          className="ka-btn ka-btn--primary ka-po-d-now__main-btn"
          onClick={() => setConfirmApprove(true)}
          disabled={busy !== null}
          aria-busy={busy === 'approve' || undefined}
        >
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
          {busy === 'approve' ? 'กำลังอนุมัติ…' : 'อนุมัติ'}
        </button>
      );
    }
    return (
      <Link key="receive" href={receiveHref(id)} className="ka-btn ka-btn--primary ka-po-d-now__main-btn">
        <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M20.25 7.5l-.625 10.632a2.25 2.25 0 0 1-2.247 2.118H6.622a2.25 2.25 0 0 1-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125Z"
          />
        </svg>
        รับสินค้าเข้าคลัง
      </Link>
    );
  });
  if (phone) buttons.reverse();

  // R3, R4, R13: what the card says for each kind of work.
  const totalText = formatBaht(vat.total);
  const progressText = progress ? `${progress.received.toLocaleString('th-TH')} / ${progress.ordered.toLocaleString('th-TH')} ${progress.unit}` : null;
  const workText = {
    draft: { heading: 'ฉบับร่าง · ยอดรวมทั้งสิ้น', figure: totalText, note: 'ยังไม่ส่งอนุมัติ ส่งแล้วผู้มีสิทธิ์จึงอนุมัติได้' },
    pending: { heading: 'รออนุมัติ · ยอดรวมทั้งสิ้น', figure: totalText, note: 'หลังอนุมัติจะแก้ไขใบนี้ไม่ได้ และเปิดใบรับสินค้าได้' },
    receiving: { heading: 'รับสินค้าแล้ว', figure: progressText, note: progress ? receiveNote(progress) : null },
    completed: { heading: 'รับสินค้าครบแล้ว', figure: progressText, note: null },
  };
  const now = work ? workText[work] : null;
  const showBar = (work === 'receiving' || work === 'completed') && progress;

  return (
    <div className="ka-page-body ka-po ka-po-d ka-po-print">
      <section className="ka-card ka-po-d-head" aria-labelledby="po-title">
        <div className="ka-po-d-dh">
          <div className="ka-po-d-dh__main">
            <div className="ka-po-d-dh__id">
              <span className="ka-po-d-dh__code">{code}</span>
              <StatusBadge tone={statusTone(status)}>{statusLabel(status)}</StatusBadge>
              {order.legacy_code && <span className="ka-po-cap">เลขเดิม {order.legacy_code}</span>}
            </div>
            <h1 id="po-title" ref={title} tabIndex={-1} className="ka-po-d-dh__name">
              {order.purchase_order_name}
            </h1>
            <p className="ka-po-cap ka-po-d-dh__sub numeric">
              {supplierName} · สั่งเมื่อ {formatThaiDate(order.purchase_date)}
            </p>
          </div>
          {headActs && (
            <div className="ka-po-d-dh__acts ka-po-noprint">
              {finished && (
                <button
                  type="button"
                  className="ka-btn"
                  onClick={() => window.print()}
                  disabled={!sheetReady}
                  aria-busy={!sheetReady || undefined}
                >
                  <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M7 9V3h10v6M7 17H5v-6h14v6h-2M7 14h10v7H7z" />
                  </svg>
                  พิมพ์ / PDF
                </button>
              )}
              {finished && canAdd && (
                <Link href={`${BASE}/new?copy=${id}`} className="ka-btn">
                  <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 8h11v11H8zM5 16V5h11" />
                  </svg>
                  สั่งซ้ำ
                </Link>
              )}
              {more.length > 0 && <RowMenu label={`ตัวเลือกเพิ่มเติมของ ${code}`} items={more} triggerClassName="ka-btn ka-btn--icon ka-po-more" />}
            </div>
          )}
        </div>
        <dl className="ka-po-d-facts">
          <div className="ka-po-d-facts__sup">
            <dt>ผู้จำหน่าย</dt>
            <dd className="ka-po-d-facts__strong">{supplierName}</dd>
          </div>
          <div>
            <dt>วันที่สั่ง</dt>
            <dd className="numeric">{formatThaiDate(order.purchase_date)}</dd>
          </div>
          <div className="ka-po-d-facts__vat">
            <dt>รูปแบบ VAT</dt>
            <dd>{vatTypeText(order.vat_type, vatRate)}</dd>
          </div>
          <div>
            <dt>ยอดรวมทั้งสิ้น</dt>
            <dd className="ka-po-d-facts__strong numeric">{totalText}</dd>
          </div>
          <div className="ka-po-d-facts__wide">
            <dt>รายละเอียด</dt>
            <dd className="ka-po-pre">{order.purchase_order_detail || '-'}</dd>
          </div>
        </dl>
      </section>

      {status === 'inactive' && (
        <div ref={cancelNote} tabIndex={-1} className="ka-banner ka-po-cancelled" role="note">
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6 6l12 12" />
          </svg>
          <span>
            <strong>ใบสั่งซื้อนี้ถูกยกเลิก</strong>
            {cancelEntry?.reason && <span className="ka-po-cancelled__why">เหตุผล: {cancelEntry.reason}</span>}
            {cancelEntry && (
              <span className="ka-po-cancelled__why">
                {cancelEntry.actor_name ? `${cancelEntry.actor_name} · ` : ''}
                {formatThaiDate(cancelEntry.created_at)}
              </span>
            )}
          </span>
        </div>
      )}

      {now && steps && (
        <section className="ka-card ka-po-d-now ka-po-noprint" aria-labelledby="po-now">
          <div className="ka-po-d-now__main">
            <h2 id="po-now" ref={workHeading} tabIndex={-1} className="ka-po-d-now__k">
              {now.heading}
            </h2>
            {now.figure && <p className="ka-po-d-now__v numeric">{now.figure}</p>}
            {showBar && (
              <div
                className="ka-po-d-meter"
                role="progressbar"
                aria-label="รับสินค้าแล้ว"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={receivePercent(progress)}
                aria-valuetext={`${progress.received.toLocaleString('th-TH')} จาก ${progress.ordered.toLocaleString('th-TH')} ${progress.unit}`}
              >
                <i style={{ width: `${receivePercent(progress)}%` }} />
              </div>
            )}
            {now.note && <p className="ka-po-cap ka-po-d-now__note numeric">{now.note}</p>}
          </div>
          <div className="ka-po-d-now__steps">
            <p className="ka-po-d-now__at">{stepLine(steps)}</p>
            <ol className="ka-po-d-steps" aria-label="ขั้นตอนใบสั่งซื้อ">
              {steps.map((step) => (
                <li key={step.short} className={`ka-po-d-step ka-po-d-step--${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
                  <span className="ka-po-d-step__bar" aria-hidden="true" />
                  <span className="ka-po-d-step__name">
                    <span className="ka-po-d-step__long">{step.label}</span>
                    <span className="ka-po-d-step__short">{step.short}</span>
                    <span className="sr-only">{STEP_STATE_TEXT[step.state]}</span>
                  </span>
                  {step.date && <span className="ka-po-cap ka-po-d-step__date numeric">{step.date}</span>}
                </li>
              ))}
            </ol>
          </div>
          {buttons.length > 0 && <div className="ka-po-d-now__go">{buttons}</div>}
        </section>
      )}

      <section className="ka-card ka-po-clip ka-po-d-items" aria-labelledby="po-items">
        <div className="ka-po-d-chd">
          <h2 id="po-items" className="ka-po-d-h2">รายการวัตถุดิบ</h2>
          <span className="ka-po-cap numeric">{lines.length.toLocaleString('th-TH')} รายการ</span>
        </div>
        {lines.length === 0 ? (
          <p className="ka-po-cp ka-po-cap">ไม่มีรายการวัตถุดิบ</p>
        ) : (
          <div className="ka-po-d-tw">
            <table className="ka-po-it ka-po-d-it">
              <caption className="sr-only">รายการวัตถุดิบใน {code}</caption>
              <thead>
                <tr>
                  <th scope="col">วัตถุดิบ</th>
                  <th scope="col" className="ka-po-r">จำนวน</th>
                  <th scope="col" className="ka-po-d-it__unit">หน่วย</th>
                  <th scope="col" className="ka-po-r ka-po-d-it__price">ราคา/หน่วย</th>
                  {hasBalance && <th scope="col" className="ka-po-r ka-po-d-it__recv">รับแล้ว</th>}
                  <th scope="col" className="ka-po-r">รวม (บาท)</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const unit = line.productUnit?.product_unit_name ?? '';
                  const qty = Number(line.purchase_order_list_qty).toLocaleString('th-TH');
                  const got = hasBalance ? lineReceipt(line) : null;
                  return (
                    <tr key={line.purchase_order_list_id ?? `${line.material_id}-${index}`}>
                      <th scope="row" className="ka-po-it__name ka-po-d-it__name">{line.material?.material_name ?? '-'}</th>
                      <td className="ka-po-r numeric ka-po-it__qty">
                        {qty}
                        {/* Below 1024 the unit column is gone, so the unit joins the quantity (R6); a phone adds the price and what came in (R8). */}
                        {unit && <span className="ka-po-d-it__u"> {unit}</span>}
                        <span className="ka-po-d-it__qp"> × {formatBaht(Number(line.purchase_order_list_price))}</span>
                        {got && (
                          <span className="ka-po-d-it__rs">
                            {' · '}
                            <b className={`ka-po-d-got ka-po-d-got--${got.tone}`}>{got.short}</b>
                          </span>
                        )}
                      </td>
                      <td className="ka-po-d-it__unit">{unit || '-'}</td>
                      <td className="ka-po-r numeric ka-po-d-it__price">{formatMoney(Number(line.purchase_order_list_price))}</td>
                      {got && <td className={`ka-po-r numeric ka-po-d-it__recv ka-po-d-got ka-po-d-got--${got.tone}`}>{got.text}</td>}
                      <td className="ka-po-r numeric ka-po-it__sum ka-po-strong">
                        <span className="ka-po-d-it__baht">฿</span>
                        {formatMoney(lineTotal(line))}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <dl className="ka-po-tot">
          <div>
            <dt>ยอดก่อน VAT</dt>
            <dd className="numeric">{formatBaht(vat.subtotal)}</dd>
          </div>
          <div>
            <dt>{order.vat_type === 'include' ? `VAT ${vatRate}% (รวมในราคาแล้ว)` : order.vat_type === 'exclude' ? `VAT ${vatRate}%` : 'VAT'}</dt>
            <dd className="numeric">{order.vat_type === 'include' || order.vat_type === 'exclude' ? formatBaht(vat.vatAmount) : 'ไม่คิด'}</dd>
          </div>
          <div className="ka-po-tot__g">
            <dt>ยอดรวมทั้งสิ้น</dt>
            <dd className="numeric">{totalText}</dd>
          </div>
        </dl>
      </section>

      {/* One panel at every width (R7): a phone folds it, so the history loads once per visit. */}
      <details className="ka-card ka-po-d-fold ka-po-noprint" open={!phone}>
        <summary>
          <h2 id="po-history" className="ka-po-d-h2">ประวัติเอกสาร</h2>
          {/* R8 "ประวัติเอกสาร · ล่าสุด: …"; the space before "·" keeps it apart for screen readers. */}
          {latestAction && <span className="ka-po-cap ka-po-d-fold__latest"> · ล่าสุด: {latestAction}</span>}
          <svg className="ka-po-d-fold__chev" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </summary>
        <div className="ka-po-d-fold__body ka-po-d-hist">
          <DocumentHistoryPanel
            key={historyKey}
            endpoint={`/purchase-order/${id}/history`}
            variant="timeline"
            limit={3}
            onEntries={setHistory}
            documentLabel={[order.purchase_order_code, order.purchase_order_name].filter(Boolean).join(' · ')}
          />
        </div>
      </details>

      <ConfirmDialog
        isOpen={confirmApprove}
        title="อนุมัติใบสั่งซื้อ"
        message={`อนุมัติ ${code} “${order.purchase_order_name}” ยอด ${formatBaht(vat.total)} หลังอนุมัติจะแก้ไขใบนี้ไม่ได้ และเปิดใบรับสินค้าได้`}
        confirmLabel="อนุมัติ"
        cancelLabel="ยังไม่อนุมัติ"
        tone="neutral"
        bottom_className="ka-btn ka-btn--primary min-h-11"
        onCancel={() => setConfirmApprove(false)}
        onConfirm={() => void approve()}
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        title="ลบใบสั่งซื้อ"
        message={`ลบ ${code} “${order.purchase_order_name}” และรายการวัตถุดิบทั้งหมดในใบนี้ ลบแล้วกู้คืนไม่ได้`}
        confirmLabel="ลบใบสั่งซื้อ"
        cancelLabel="ไม่ลบ"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
      {rejecting && (
        <CancellationDialog
          title={`ยกเลิกใบสั่งซื้อ ${code}`}
          onClose={() => setRejecting(false)}
          onConfirm={async (reason) => {
            await axiosInstance.post(`/purchase-order/${id}/reject`, { reason });
            toast({ message: `ยกเลิกใบสั่งซื้อ ${code} แล้ว`, tone: 'success' });
            focusNext.current = 'rejected';
            changed();
          }}
        />
      )}
      <PurchaseOrderPrint order={order} vatRate={vatRate} cancelled={printCancelled} onReady={markSheetReady} />
    </div>
  );
}
