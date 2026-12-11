'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import Cookies from 'js-cookie';
import axiosInstance from '@/lib/axios';
import PurchaseReceiptModel from '@/models/purchase-receipt';
import type { PurchaseOrder } from '@/types/purchase-order';
import { usePermissions } from '@/hooks/usePermissions';
import { useIsPhone } from '@/hooks/useMediaQuery';
import useVatRate from '@/hooks/useVatRate';
import { usePageCrumb } from '@/lib/page-crumb';
import { formatThaiDate } from '@/lib/date-format';
import { getApiErrorMessage } from '@/lib/api-error';
import CancellationDialog from '@/components/CancellationDialog';
import ConfirmDialog from '@/components/ConfirmDialog';
import DocumentCode from '@/components/DocumentCode';
import RowMenu, { RowMenuItem } from '@/components/RowMenu';
import StatusBadge from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import DocumentHistoryPanel, { DocumentHistoryEntry } from '@/components/document-history/DocumentHistoryPanel';
import { actionStyle } from '@/components/document-history/history-entry';
import { formatBaht, formatMoney, orderLines, statusLabel } from '../../purchase-orders/lib/po-display';
import { revealAndFocus } from '../../sale-orders/lib/so-display';
import {
  approvalEntry,
  canReceiveMore,
  orderProgress,
  progressPercent,
  Receipt,
  receiptLines,
  receiptLineTotal,
  receiptQuantityText,
  receiptStatusLabel,
  receiptStatusTone,
  receiptVatRate,
  receiptVatSummary,
  receiptWork,
  stockEffect,
  vatTypeText,
} from '../lib/pr-display';
import GoodsReceiptPrint from './gr-print';

const purchaseReceiptModel = new PurchaseReceiptModel();
const BASE = '/admin/purchase-receipt';
const NO_UNITS = new Map<number, string>();

interface Props {
  receipt: Receipt;
  /** The order it was received against, for its progress and status; null if it could not load. */
  order: PurchaseOrder | null;
  /** Reloads the receipt after it was approved or cancelled. */
  onChanged: () => void;
}

/** Where focus goes once the page has the result of an action (R9). */
type FocusNext = 'approved' | 'rejected' | 'approve-failed' | null;

const PrintIcon = () => (
  <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d="M7 9V3h10v6M7 17H5v-6h14v6h-2M7 14h10v7H7z" />
  </svg>
);

export default function ReceiptDetail({ receipt, order, onChanged }: Props) {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const settingsRate = useVatRate();
  const phone = useIsPhone();
  const { can } = usePermissions();
  const canApprove = can('purchase_receipt', 'approve');
  const canEdit = can('purchase_receipt', 'edit');
  const canDelete = can('purchase_receipt', 'delete');
  const canReject = can('purchase_receipt', 'reject');
  const canAdd = can('purchase_receipt', 'add');

  const [confirmApprove, setConfirmApprove] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState<'approve' | 'delete' | null>(null);
  const [history, setHistory] = useState<DocumentHistoryEntry[]>([]);
  const [historyKey, setHistoryKey] = useState(0);

  const workHeading = useRef<HTMLHeadingElement>(null);
  const cancelNote = useRef<HTMLDivElement>(null);
  const approveButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<FocusNext>(null);

  const id = receipt.purchase_receipt_id;
  const code = receipt.purchase_receipt_code ?? '';
  const status = receipt.purchase_receipt_status;
  const poCode = receipt.purchaseOrder?.purchase_order_code ?? order?.purchase_order_code ?? '';
  const poName = poCode ? `ใบสั่งซื้อ ${poCode}` : 'ใบสั่งซื้อ';
  const poHref = receipt.purchase_order_id ? `/admin/purchase-orders/${receipt.purchase_order_id}` : null;
  usePageCrumb({ back: { label: 'ใบรับสินค้า', href: BASE }, current: code || 'ใบรับสินค้า' });

  const lines = receiptLines(receipt);
  const vatRate = receiptVatRate(receipt, settingsRate);
  const vat = receiptVatSummary(receipt, settingsRate);
  const supplierName = receipt.supplier?.supplier_name ?? order?.supplier?.supplier_name ?? '-';
  const qtyText = receiptQuantityText(receipt, NO_UNITS);
  const progress = order ? orderProgress(orderLines(order), NO_UNITS) : null;
  const cancelEntry = history.find((entry) => entry.action === 'rejected' || entry.action === 'cancelled');
  const approval = approvalEntry(history);
  const latestAction = history[0] ? actionStyle(history[0].action).label : null;
  const work = receiptWork(status, { approve: canApprove, edit: canEdit });
  const receiveMore = canReceiveMore(status, order?.purchase_order_status, canAdd);

  // TASK-0412: the A4 sheet is built on load (fixed paper colours); printing waits for its measured pages.
  const [sheetReady, setSheetReady] = useState(false);
  const markSheetReady = useCallback(() => setSheetReady(true), []);

  // "พิมพ์" in the list's row menu opens this page with ?print=1. The print waits for the sheet's measured
  // pages (TASK-0412), and removing the parameter re-runs this effect, so the timer is not tied to it; it
  // prints only if the page is still open (TASK-0325 review F2).
  const printed = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (params?.get('print') !== '1' || printed.current || !sheetReady) return;
    printed.current = true;
    window.setTimeout(() => {
      if (mounted.current) window.print();
    }, 300);
    router.replace(`${BASE}/${id}`, { scroll: false });
  }, [params, router, id, sheetReady]);

  // R9: once the reloaded receipt shows the result, focus lands on it, never on the body. The work card's
  // heading may sit in a closed fold on a phone, so the fold opens first (TASK-0383 F3).
  useEffect(() => {
    const next = focusNext.current;
    if (next === 'approved' && status === 'approved') {
      focusNext.current = null;
      revealAndFocus(workHeading.current);
    } else if (next === 'rejected' && status === 'rejected') {
      focusNext.current = null;
      revealAndFocus(cancelNote.current);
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
      await purchaseReceiptModel.approvePurchaseReceipt(id, user.employee_id);
      toast({ message: `อนุมัติใบรับสินค้า ${code} แล้ว สต็อกเพิ่ม ${qtyText}`, tone: 'success' });
      focusNext.current = 'approved';
      changed();
    } catch (error) {
      toast({ message: `อนุมัติ ${code} ไม่สำเร็จ ${getApiErrorMessage(error)}`, tone: 'danger' });
      focusNext.current = 'approve-failed';
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setConfirmDelete(false);
    setBusy('delete');
    try {
      await purchaseReceiptModel.deletePurchaseReceipt(id);
      toast({ message: `ลบใบรับสินค้า ${code} แล้ว`, tone: 'success' });
      router.push(BASE);
    } catch (error) {
      toast({ message: `ลบ ${code} ไม่สำเร็จ ${getApiErrorMessage(error)}`, tone: 'danger' });
      setBusy(null);
    }
  };

  const print = () => {
    if (sheetReady) window.print();
  };

  const more: RowMenuItem[] = [];
  if (status === 'pending') more.push({ label: 'พิมพ์', onSelect: print, disabled: !sheetReady });
  if (status === 'pending' && canDelete) more.push({ label: 'ลบ', icon: 'delete', tone: 'danger', onSelect: () => setConfirmDelete(true) });
  const cancellable = (status === 'pending' || status === 'approved') && canReject;
  const invoiceCodes = receipt.invoice_codes ?? [];
  if (cancellable && invoiceCodes.length === 0) {
    more.push({ label: 'ยกเลิกเอกสาร', icon: 'cancel', tone: 'danger', onSelect: () => setRejecting(true) });
  }

  const title = receipt.purchase_receipt_detail?.trim() || (poCode ? `รับจาก ${poCode}` : 'ใบรับสินค้า');
  // TASK-0412 R4: the sheet prints the approval only while the receipt stands approved, and the screen's cancelled note.
  const approvedAt = receipt.approval?.at ?? approval?.at;
  const approvedBy = receipt.approval ? receipt.approval.by : approval?.by;
  const printApproval =
    status === 'approved' && approvedAt ? `${formatThaiDate(approvedAt)}${approvedBy ? ` โดย ${approvedBy}` : ''}` : undefined;
  const printCancelled =
    status === 'rejected'
      ? [cancelEntry?.reason && `เหตุผล: ${cancelEntry.reason}`, cancelEntry?.actor_name, cancelEntry && formatThaiDate(cancelEntry.created_at)]
          .filter(Boolean)
          .join(' · ')
      : undefined;
  const cancelEffect =
    status === 'approved'
      ? `คืนยอดคงเหลือ ${qtyText} ให้ใบสั่งซื้อ ${poCode} และดึงสต็อกที่เพิ่มไว้คืน`
      : `คืนยอดคงเหลือ ${qtyText} ให้ใบสั่งซื้อ ${poCode}`;

  // The work card's buttons, in the order a wide screen reads them; a phone stacks the main one first (R8).
  const buttons: ReactNode[] = [];
  if (work === 'pending') {
    if (canEdit) {
      buttons.push(
        <Link key="edit" href={`${BASE}/${id}/edit`} className="ka-btn">
          แก้ไข
        </Link>,
      );
    }
    if (canApprove) {
      buttons.push(
        <button
          key="approve"
          ref={approveButton}
          type="button"
          className="ka-btn ka-btn--primary ka-pr-d-now__main-btn"
          onClick={() => setConfirmApprove(true)}
          disabled={busy !== null}
          aria-busy={busy === 'approve' || undefined}
        >
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
          </svg>
          {busy === 'approve' ? 'กำลังอนุมัติ…' : 'อนุมัติ'}
        </button>,
      );
    }
  } else if (work === 'approved') {
    buttons.push(
      <button key="print" type="button" className="ka-btn" onClick={print} disabled={!sheetReady} aria-busy={!sheetReady || undefined}>
        <PrintIcon />
        พิมพ์ / PDF
      </button>,
    );
    if (poHref) {
      buttons.push(
        <Link key="po" href={poHref} className="ka-btn">
          เปิดใบสั่งซื้อ
        </Link>,
      );
    }
    if (receiveMore) {
      buttons.push(
        <Link key="more" href={`${BASE}/new?po=${encodeURIComponent(receipt.purchase_order_id)}`} className="ka-btn ka-btn--primary ka-pr-d-now__main-btn">
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
          </svg>
          รับสินค้าเพิ่มจาก {poCode || 'ใบสั่งซื้อ'}
        </Link>,
      );
    }
  }
  if (phone) buttons.reverse();

  // No `ka-pr` on the root: payment-receipts.css styles `.ka-pr` and `.ka-pr h2` and stays loaded once that page was opened.
  return (
    <div className="ka-page-body ka-po ka-pr-d ka-po-print">
      <section className="ka-card ka-pr-d-head" aria-labelledby="pr-title">
        <div className="ka-pr-d-dh">
          <div className="ka-pr-d-dh__main">
            <div className="ka-pr-d-dh__id">
              <span className="ka-pr-d-dh__code">
                <DocumentCode code={code} />
              </span>
              <StatusBadge tone={receiptStatusTone(status)}>{receiptStatusLabel(status)}</StatusBadge>
              {receipt.legacy_code && <span className="ka-po-cap">เลขเดิม {receipt.legacy_code}</span>}
            </div>
            <h1 id="pr-title" className="ka-pr-d-dh__name">{title}</h1>
            <p className="ka-po-cap ka-pr-d-dh__sub numeric">
              {supplierName} · รับเมื่อ {formatThaiDate(receipt.entry_date)}
            </p>
          </div>
          {(status === 'rejected' || more.length > 0) && (
            <div className="ka-pr-d-dh__acts ka-po-noprint">
              {status === 'rejected' && (
                <button type="button" className="ka-btn" onClick={print} disabled={!sheetReady} aria-busy={!sheetReady || undefined}>
                  <PrintIcon />
                  พิมพ์ / PDF
                </button>
              )}
              {more.length > 0 && <RowMenu label={`ตัวเลือกเพิ่มเติมของ ${code}`} items={more} triggerClassName="ka-btn ka-btn--icon ka-po-more" />}
            </div>
          )}
        </div>
        <dl className="ka-pr-d-facts">
          <div>
            <dt>อ้างอิงใบสั่งซื้อ</dt>
            <dd>
              {poCode && poHref ? (
                <Link href={poHref} className="ka-pr-d-facts__link">
                  {poCode} →<span className="sr-only"> เปิดใบสั่งซื้อ</span>
                </Link>
              ) : (
                '-'
              )}
            </dd>
          </div>
          <div>
            <dt>วันที่รับ</dt>
            <dd className="numeric">{formatThaiDate(receipt.entry_date)}</dd>
          </div>
          <div className="ka-pr-d-facts__sup">
            <dt>ผู้จำหน่าย</dt>
            <dd className="ka-pr-d-facts__strong">{supplierName}</dd>
          </div>
          <div className="ka-pr-d-facts__vat">
            <dt>รูปแบบ VAT</dt>
            <dd>{vatTypeText(receipt.vat_type, vatRate)}</dd>
          </div>
          <div>
            <dt>ยอดรวมทั้งสิ้น</dt>
            <dd className="ka-pr-d-facts__strong numeric">{formatBaht(vat.total)}</dd>
          </div>
          <div className="ka-pr-d-facts__wide">
            <dt>หมายเหตุ</dt>
            <dd className="ka-po-pre">{receipt.purchase_receipt_detail?.trim() || '-'}</dd>
          </div>
        </dl>
      </section>

      {cancellable && invoiceCodes.length > 0 && (
        <div className="ka-banner ka-po-cancelled ka-po-noprint" role="note">
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01" />
          </svg>
          <span>
            <strong>ยกเลิกเอกสารไม่ได้</strong>
            <span className="ka-po-cancelled__why">มีใบชำระหนี้ {invoiceCodes.join(', ')} ต้องลบก่อน</span>
          </span>
        </div>
      )}

      {status === 'rejected' && (
        <div ref={cancelNote} tabIndex={-1} className="ka-banner ka-pr-outcome--neutral ka-po-cancelled" role="note">
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM6 6l12 12" />
          </svg>
          <span>
            <strong>ใบรับสินค้านี้ถูกยกเลิก</strong>
            {cancelEntry?.reason && <span className="ka-po-cancelled__why">เหตุผล: {cancelEntry.reason}</span>}
            {cancelEntry && (
              <span className="ka-po-cancelled__why numeric">
                {cancelEntry.actor_name ? `${cancelEntry.actor_name} · ` : ''}
                {formatThaiDate(cancelEntry.created_at)}
              </span>
            )}
          </span>
        </div>
      )}

      {work && (
        <section className="ka-card ka-pr-d-now ka-po-noprint" aria-labelledby="pr-now">
          <div className="ka-pr-d-now__main">
            <h2 id="pr-now" ref={workHeading} tabIndex={-1} className="ka-pr-d-now__k">
              {work === 'pending' ? 'รออนุมัติ · อนุมัติแล้วสต็อกจะเพิ่ม' : 'เพิ่มเข้าสต็อกแล้ว'}
            </h2>
            <p className={`ka-pr-d-now__v numeric${work === 'approved' ? ' ka-pr-d-now__v--ok' : ''}`}>
              {lines.length.toLocaleString('th-TH')} รายการ
            </p>
            {work === 'pending' ? (
              <p className="ka-po-cap ka-pr-d-now__note">หลังอนุมัติจะแก้ไขใบนี้ไม่ได้</p>
            ) : (
              approval && (
                <p className="ka-po-cap ka-pr-d-now__note numeric">
                  อนุมัติเมื่อ {formatThaiDate(approval.at)}
                  {approval.by ? ` โดย ${approval.by}` : ''}
                </p>
              )
            )}
          </div>
          {order && (
            <div className="ka-pr-d-now__po">
              {progress && (
                <>
                  <div className="ka-pr-d-now__pol">
                    <p className="ka-po-cap">
                      {poName} รับแล้ว{work === 'pending' ? ' (รวมใบนี้)' : ''}
                    </p>
                    <p className="ka-pr-d-now__fig numeric">
                      {progress.received.toLocaleString('th-TH')} / {progress.ordered.toLocaleString('th-TH')} {progress.unit}
                    </p>
                  </div>
                  <div
                    className="ka-pr-d-meter"
                    role="progressbar"
                    aria-label={`${poName} รับแล้ว`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progressPercent(progress)}
                    aria-valuetext={`${progress.received.toLocaleString('th-TH')} จาก ${progress.ordered.toLocaleString('th-TH')} ${progress.unit}`}
                  >
                    <i style={{ width: `${progressPercent(progress)}%` }} />
                  </div>
                </>
              )}
              <p className="ka-po-cap ka-pr-d-now__st">
                สถานะใบสั่งซื้อตอนนี้: <b>{statusLabel(order.purchase_order_status)}</b>
              </p>
            </div>
          )}
          {buttons.length > 0 && <div className="ka-pr-d-now__go">{buttons}</div>}
        </section>
      )}

      <section className="ka-card ka-po-clip ka-pr-d-items" aria-labelledby="pr-items">
        <div className="ka-pr-d-chd">
          <h2 id="pr-items" className="ka-pr-d-h2">รายการที่รับ</h2>
          <span className="ka-po-cap numeric">{lines.length.toLocaleString('th-TH')} รายการ</span>
        </div>
        {lines.length === 0 ? (
          <p className="ka-po-cp ka-po-cap">ไม่มีรายการที่รับ</p>
        ) : (
          <div className="ka-pr-d-tw">
            <table className="ka-po-it ka-pr-d-it">
              <caption className="sr-only">รายการที่รับและผลต่อสต็อกใน {code}</caption>
              <thead>
                <tr>
                  <th scope="col">วัตถุดิบ</th>
                  <th scope="col" className="ka-po-r">จำนวนรับ</th>
                  <th scope="col" className="ka-po-r ka-pr-d-it__price">ราคา/หน่วย</th>
                  <th scope="col" className="ka-po-r">รวม (บาท)</th>
                  <th scope="col" className="ka-po-r ka-pr-d-it__fx">ผลต่อสต็อก</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => {
                  const unit = line.productUnit?.product_unit_name ?? '';
                  const name = line.material?.material_name ?? line.purchaseOrderList?.material?.material_name ?? '-';
                  const qty = Number(line.purchase_receipt_list_qty);
                  const price = Number(line.purchase_receipt_list_price);
                  const effect = stockEffect(status, qty, unit);
                  return (
                    <tr key={line.purchase_receipt_list_id ?? `${line.purchase_order_list_id}-${index}`}>
                      <th scope="row" className="ka-po-it__name ka-pr-d-it__name">{name}</th>
                      <td className="ka-po-r numeric ka-po-it__qty">
                        {qty.toLocaleString('th-TH')} {unit}
                        <span className="ka-pr-d-it__qp"> × {formatBaht(price)}</span>
                        <span className="ka-pr-d-it__fxs">
                          {' · '}
                          <b className={`ka-pr-d-fx ka-pr-d-fx--${effect.tone}`}>{effect.short}</b>
                        </span>
                      </td>
                      <td className="ka-po-r numeric ka-pr-d-it__price">{formatMoney(price)}</td>
                      <td className="ka-po-r numeric ka-po-it__sum ka-po-strong">{formatMoney(receiptLineTotal(line))}</td>
                      <td className={`ka-po-r numeric ka-pr-d-it__fx ka-pr-d-fx ka-pr-d-fx--${effect.tone}`}>{effect.text}</td>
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
            <dt>{receipt.vat_type === 'include' ? `VAT ${vatRate}% (รวมในราคาแล้ว)` : receipt.vat_type === 'exclude' ? `VAT ${vatRate}%` : 'VAT'}</dt>
            <dd className="numeric">{receipt.vat_type === 'include' || receipt.vat_type === 'exclude' ? formatBaht(vat.vatAmount) : 'ไม่คิด'}</dd>
          </div>
          <div className="ka-po-tot__g">
            <dt>ยอดรวมทั้งสิ้น</dt>
            <dd className="numeric">{formatBaht(vat.total)}</dd>
          </div>
        </dl>
      </section>

      {/* One panel at every width (R7): a phone folds it, so the history loads once per visit. */}
      <details className="ka-card ka-pr-d-fold ka-po-noprint" open={!phone}>
        <summary>
          <h2 id="pr-history" className="ka-pr-d-h2">ประวัติเอกสาร</h2>
          {/* R8 "ประวัติเอกสาร · ล่าสุด: …" (owner, 2026-12-02 D7); the space before "·" keeps it apart for screen readers. */}
          {latestAction && <span className="ka-po-cap"> · ล่าสุด: {latestAction}</span>}
          <svg className="ka-pr-d-fold__chev" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </summary>
        <div className="ka-pr-d-fold__body ka-pr-d-hist">
          <DocumentHistoryPanel key={historyKey} endpoint={`/purchase-receipt/${id}/history`} variant="timeline" limit={3} onEntries={setHistory} documentLabel={receipt.purchase_receipt_code || undefined} />
        </div>
      </details>

      <ConfirmDialog
        isOpen={confirmApprove}
        title="อนุมัติใบรับสินค้า"
        message={`อนุมัติ ${code} ยอด ${formatBaht(vat.total)} แล้วสต็อกวัตถุดิบจะเพิ่ม ${qtyText} หลังอนุมัติจะแก้ไขหรือลบใบนี้ไม่ได้`}
        confirmLabel="อนุมัติ"
        cancelLabel="ยังไม่อนุมัติ"
        tone="neutral"
        bottom_className="ka-btn ka-btn--primary min-h-11"
        onCancel={() => setConfirmApprove(false)}
        onConfirm={() => void approve()}
      />
      <ConfirmDialog
        isOpen={confirmDelete}
        title="ลบใบรับสินค้า"
        message={`ลบ ${code} จำนวนที่ใบนี้รับไว้ (${qtyText}) จะคืนเป็นยอดคงเหลือของใบสั่งซื้อ ${poCode} ลบแล้วกู้คืนไม่ได้`}
        confirmLabel="ลบใบรับสินค้า"
        cancelLabel="ไม่ลบ"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => void remove()}
      />
      {rejecting && (
        <CancellationDialog
          title={`ยกเลิก ${code}: ${cancelEffect}`}
          onClose={() => setRejecting(false)}
          onConfirm={async (reason) => {
            await axiosInstance.post(`/purchase-receipt/${id}/reject`, { reason });
            toast({ message: `ยกเลิกใบรับสินค้า ${code} แล้ว`, tone: 'success' });
            focusNext.current = 'rejected';
            changed();
          }}
        />
      )}
      <GoodsReceiptPrint
        receipt={receipt}
        order={order}
        settingsRate={settingsRate}
        title={title}
        approval={printApproval}
        cancelled={printCancelled}
        onReady={markSheetReady}
      />
    </div>
  );
}
