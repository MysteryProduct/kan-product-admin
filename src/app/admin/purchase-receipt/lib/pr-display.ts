import type { BadgeTone } from '@/components/StatusBadge';
import { calculateVatSummary, VatSummary, VatType } from '@/lib/vat';
import type { PurchaseReceipt, PurchaseReceiptListItem } from '@/types/purchase-receipt';

/** The API also returns the rate a receipt was saved with (0 when it has no VAT). */
export type Receipt = PurchaseReceipt & { vat_rate?: number | string | null };

export type ReceiptStatus = PurchaseReceipt['purchase_receipt_status'];

// Every status the API writes: pending when saved, approved (stock added) and rejected ("ยกเลิกเอกสาร").
export const RECEIPT_STATUS_LABELS: Record<ReceiptStatus, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ยกเลิก',
};

const RECEIPT_STATUS_TONE: Record<ReceiptStatus, BadgeTone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'neutral',
};

export function receiptStatusLabel(status: string | undefined): string {
  return (status && RECEIPT_STATUS_LABELS[status as ReceiptStatus]) || '-';
}

export function receiptStatusTone(status: string | undefined): BadgeTone {
  return (status && RECEIPT_STATUS_TONE[status as ReceiptStatus]) || 'neutral';
}

export function receiptLines(receipt: PurchaseReceipt): PurchaseReceiptListItem[] {
  return receipt.purchaseReceiptLists ?? [];
}

export function receiptLineTotal(line: PurchaseReceiptListItem): number {
  return Number(line.purchase_receipt_list_total) || Number(line.purchase_receipt_list_qty) * Number(line.purchase_receipt_list_price);
}

/** The rate a receipt was saved with; one saved before the API kept it uses today's setting. */
export function receiptVatRate(receipt: Receipt, fallbackRate: number): number {
  const saved = Number(receipt.vat_rate);
  return receipt.vat_rate !== null && receipt.vat_rate !== undefined && Number.isFinite(saved) ? saved : fallbackRate;
}

/**
 * The API saves `purchase_receipt_total` as the sum of the lines, before VAT when VAT is added on top,
 * and keeps the grand total in `purchase_receipt_subtotal`. Every screen works the totals out from
 * the line sum with the shared calculateVatSummary, so the list, the detail page and the form agree.
 */
export function receiptVatSummary(receipt: Receipt, fallbackRate: number): VatSummary {
  const base = Number(receipt.purchase_receipt_total) || receiptLines(receipt).reduce((sum, line) => sum + receiptLineTotal(line), 0);
  return calculateVatSummary(base, (receipt.vat_type || 'none') as VatType, receiptVatRate(receipt, fallbackRate));
}

/** Product unit names by id; list rows carry only the id. */
export type UnitNames = ReadonlyMap<number, string>;

interface QtyLine {
  qty: number;
  unitId?: number | null;
  unitName?: string | null;
}

/** "120 ชิ้น", or "2 รายการ" when the lines are counted in different units. */
export function quantityText(lines: QtyLine[], units: UnitNames): string {
  const total = lines.reduce((sum, line) => sum + line.qty, 0);
  const names = new Set(lines.map((line) => line.unitName || (line.unitId ? units.get(Number(line.unitId)) : undefined) || ''));
  if (names.size === 1) {
    const [name] = [...names];
    return `${total.toLocaleString('th-TH')} ${name || 'หน่วย'}`;
  }
  return `${lines.length.toLocaleString('th-TH')} รายการ`;
}

export function receiptQuantityText(receipt: PurchaseReceipt, units: UnitNames): string {
  return quantityText(
    receiptLines(receipt).map((line) => ({
      qty: Number(line.purchase_receipt_list_qty) || 0,
      unitId: line.product_unit_id,
      unitName: line.productUnit?.product_unit_name,
    })),
    units,
  );
}

export interface OrderLineQty {
  purchase_order_list_qty: number | string;
  purchase_order_list_balance_qty?: number | string | null;
  product_unit_id?: number | null;
  productUnit?: { product_unit_name: string } | null;
}

export interface Progress {
  received: number;
  ordered: number;
  /** A unit name, or "รายการครบ" when lines in different units are counted instead. */
  unit: string;
}

/**
 * How much of an order has been received: ordered minus what is still to receive. Lines in different
 * units cannot be added up, so then it counts the lines received in full. Null without line data.
 */
export function orderProgress(lines: OrderLineQty[] | undefined, units: UnitNames): Progress | null {
  if (!lines || lines.length === 0) return null;
  if (lines.some((line) => line.purchase_order_list_balance_qty === null || line.purchase_order_list_balance_qty === undefined)) return null;
  const receivedOf = (line: OrderLineQty) =>
    Math.max(0, Number(line.purchase_order_list_qty) - Number(line.purchase_order_list_balance_qty));
  const names = new Set(lines.map((line) => line.productUnit?.product_unit_name || (line.product_unit_id ? units.get(Number(line.product_unit_id)) : undefined) || ''));
  if (names.size === 1) {
    const [name] = [...names];
    return {
      received: lines.reduce((sum, line) => sum + receivedOf(line), 0),
      ordered: lines.reduce((sum, line) => sum + Number(line.purchase_order_list_qty), 0),
      unit: name || 'หน่วย',
    };
  }
  return {
    received: lines.filter((line) => receivedOf(line) >= Number(line.purchase_order_list_qty)).length,
    ordered: lines.length,
    unit: 'รายการครบ',
  };
}

export function vatTypeText(vatType: string | undefined, rate: number): string {
  if (vatType === 'include') return `ราคารวม VAT ${rate}%`;
  if (vatType === 'exclude') return `แยก VAT ${rate}%`;
  return 'ไม่คิด VAT';
}

export function vatShortText(vatType: string | undefined): string {
  if (vatType === 'include') return 'รวม VAT';
  if (vatType === 'exclude') return 'แยก VAT';
  return 'ไม่คิด VAT';
}

// ---------- detail page (TASK-0386: one column, the stock effect in the table) ----------

/** Which work card the detail shows: none for a cancelled receipt, or for a pending one nobody here may act on (D5). */
export type ReceiptWork = 'pending' | 'approved' | null;

export function receiptWork(status: string | undefined, may: { approve: boolean; edit: boolean }): ReceiptWork {
  if (status === 'pending') return may.approve || may.edit ? 'pending' : null;
  if (status === 'approved') return 'approved';
  return null;
}

export interface StockEffect {
  /** The table's "ผลต่อสต็อก" cell. */
  text: string;
  /** The shorter phone line. */
  short: string;
  tone: 'warning' | 'success' | 'muted';
}

/** What a receipt line does to stock: added on approval, added already, or nothing once cancelled. */
export function stockEffect(status: string | undefined, qty: number, unit: string): StockEffect {
  const amount = `+${qty.toLocaleString('th-TH')}${unit ? ` ${unit}` : ''}`;
  if (status === 'approved') return { text: `${amount} เพิ่มแล้ว`, short: 'เพิ่มสต็อกแล้ว', tone: 'success' };
  if (status === 'pending') return { text: `${amount} เมื่ออนุมัติ`, short: '+สต็อกเมื่ออนุมัติ', tone: 'warning' };
  return { text: 'ไม่มีผลต่อสต็อก', short: 'ไม่มีผลต่อสต็อก', tone: 'muted' };
}

/**
 * "รับสินค้าเพิ่มจาก …" (D2): an approved receipt whose order still takes goods, for someone who may receive.
 * Without the order's status (it did not load) the button stays away rather than lead to a refusal.
 */
export function canReceiveMore(receiptStatus: string | undefined, orderStatus: string | undefined, mayAdd: boolean): boolean {
  return receiptStatus === 'approved' && mayAdd && (orderStatus === 'active' || orderStatus === 'partial');
}

/** The share of the order received, rounded, for the progress bar. */
export function progressPercent(progress: Progress): number {
  if (!progress.ordered) return 0;
  return Math.round(Math.min(100, Math.max(0, (progress.received / progress.ordered) * 100)));
}

interface HistoryLine {
  action: string;
  created_at: string;
  actor_name?: string | null;
}

const ID_ONLY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** When and by whom the receipt was approved, from its history (newest first); null when it is not there. */
export function approvalEntry(entries: readonly HistoryLine[]): { at: string; by: string | null } | null {
  const entry = entries.find((item) => item.action === 'approved');
  if (!entry) return null;
  const name = entry.actor_name?.trim();
  return { at: entry.created_at, by: name && !ID_ONLY.test(name) ? name : null };
}
