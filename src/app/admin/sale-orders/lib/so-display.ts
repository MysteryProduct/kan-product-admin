import type { BadgeTone } from '@/components/StatusBadge';
import { SALE_ORDER_STATUS_TONE } from '@/lib/status-tones';
import type { SaleOrder, SaleOrderList, SaleOrderStatus } from '@/types/sale-order';

export const SALE_ORDER_STATUS_LABELS: Record<SaleOrderStatus, string> = {
  pending: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  partial: 'ชำระบางส่วน',
  paid: 'ชำระครบแล้ว',
  cancelled: 'ยกเลิก',
  partially_returned: 'คืนสินค้าบางส่วน',
  returned: 'คืนสินค้าทั้งหมด',
};

export function statusLabel(status: string | undefined): string {
  return (status && SALE_ORDER_STATUS_LABELS[status as SaleOrderStatus]) || status || '-';
}

export function statusTone(status: string | undefined): BadgeTone {
  return (status && SALE_ORDER_STATUS_TONE[status]) || 'neutral';
}

export const SALE_ORDER_TYPE_OPTIONS = [
  { value: 'custom', label: 'งานผลิต Custom' },
  { value: 'store', label: 'หน้าร้านออนไลน์' },
  { value: 'order', label: 'ขายจากการสั่งซื้อ' },
  { value: 'online', label: 'ขายบนเว็บไซต์' },
] as const;

/** Types the create and edit forms offer; custom and store orders come from their own checkouts. */
export const FORM_TYPE_OPTIONS = SALE_ORDER_TYPE_OPTIONS.filter((option) => option.value === 'order' || option.value === 'online');

export function typeLabel(type: string | undefined): string {
  return SALE_ORDER_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? 'ขายบนเว็บไซต์';
}

export function orderLines(order: SaleOrder): SaleOrderList[] {
  return order.saleOrderLists ?? [];
}

export function lineTotal(line: SaleOrderList): number {
  return Number(line.sale_order_list_total) || Number(line.sale_order_list_qty) * Number(line.sale_order_list_price);
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/** The amount that has to be paid: the API's `sale_order_subtotal`, VAT and shipping included. */
export function payable(order: SaleOrder): number {
  return Number(order.sale_order_subtotal ?? order.sale_order_total) || 0;
}

export function vatAmount(order: SaleOrder): number {
  return Number(order.sale_order_vat_amount) || 0;
}

/** Before VAT, shipping included when the document carries it (shipping is a VAT-included price). */
export function beforeVat(order: SaleOrder): number {
  return round2(payable(order) - vatAmount(order));
}

export interface PaymentState {
  /** 0–100, clamped. */
  percent: number;
  paid: number;
  due: number;
  /** What the order is worth now: the payable amount less returned goods. */
  total: number;
  text: string;
  tone: 'none' | 'part' | 'full' | 'refund';
}

/**
 * How far an order is paid, from the net received amount. A cancelled order never opened for payment,
 * and an order that was returned shows what was kept after the refund.
 */
export function paymentState(order: SaleOrder, received?: number): PaymentState {
  const paid = round2(Number(received ?? order.amount_paid ?? 0)) || 0;
  const status = order.sale_order_status;
  // The API keeps the order's amount after a return and records the refund as a negative receipt, so what is
  // still owed is measured against the value kept.
  const returned = returnedValue(order);
  const total = valueKept(order);
  const due = Math.max(0, round2(total - paid));
  const percent = total > 0 ? Math.max(0, Math.min(100, Math.round((paid / total) * 100))) : 100;
  if (status === 'cancelled') return { percent: 0, paid, due: 0, total, text: 'ยกเลิกก่อนอนุมัติ', tone: 'none' };
  if (status === 'pending') return { percent: 0, paid, due, total, text: 'ยังไม่เปิดรับชำระ', tone: 'none' };
  if (status === 'partially_returned' || status === 'returned') {
    // The refund is only what was received beyond the value kept, so the row names the goods' value, not a refund.
    const text = due > 0 ? `คืนสินค้า ${formatBaht(returned)} · ค้าง ${formatBaht(due)}` : `คืนสินค้า ${formatBaht(returned)} · รับครบ`;
    return { percent, paid, due, total, text, tone: 'refund' };
  }
  if (paid <= 0) return { percent: 0, paid, due, total, text: 'ยังไม่รับชำระ', tone: 'none' };
  if (due <= 0) return { percent: 100, paid, due: 0, total, text: 'รับครบแล้ว', tone: 'full' };
  return { percent, paid, due, total, text: `รับแล้ว ${percent}% · ค้าง ${formatBaht(due)}`, tone: 'part' };
}

/** What the order is worth now: the payable amount less returned goods, 0 once they all came back (TASK-0421). */
export function valueKept(order: SaleOrder): number {
  if (order.value_kept != null) return Number(order.value_kept);
  if (order.sale_order_status === 'returned') return 0;
  return Math.max(0, round2(payable(order) - returnedValue(order)));
}

/**
 * What a return would pay back: the part of the money received that is more than the goods the customer then
 * keeps. The same rule as the API's `returnItems` (TASK-0421 R1).
 */
export function refundOf(order: SaleOrder, quantities: Record<string, number>, received: number): number {
  const saleOrderLists = orderLines(order).map((line) => ({
    ...line,
    returned_qty: Number(line.returned_qty ?? 0) + (quantities[line.sale_order_list_id ?? ''] ?? 0),
  }));
  const all = saleOrderLists.every((line) => line.returned_qty === Number(line.sale_order_list_qty));
  const kept = all ? 0 : valueKept({ ...order, saleOrderLists });
  return Math.max(0, round2(received - kept));
}

/**
 * The value of the goods that came back: quantity × price, plus VAT when the order adds VAT on top (`exclude`).
 */
export function returnedValue(order: SaleOrder): number {
  if (order.value_kept != null) return Math.max(0, round2(payable(order) - Number(order.value_kept)));
  const base = orderLines(order).reduce((sum, line) => sum + Number(line.returned_qty ?? 0) * Number(line.sale_order_list_price ?? 0), 0);
  const rate = Number(order.vat_rate ?? 0);
  return round2(order.vat_type === 'exclude' ? base * (1 + rate / 100) : base);
}

const NO_DIRECT_RETURN = ['store', 'custom'];

/**
 * What can still be returned of a line: what was sold less what came back. Only a line sold from stock (with a
 * product variant) goes back into stock; the API refuses a line sold from ready-to-sell goods of a job order.
 */
export function returnableQty(line: SaleOrderList): number {
  if (!line.product_variant_id) return 0;
  return Math.max(0, Number(line.sale_order_list_qty) - Number(line.returned_qty ?? 0));
}

/**
 * A back-office order sold only from ready-to-sell goods of finished jobs (TASK-0418). Those goods leave
 * สินค้าพร้อมขาย when the order is saved and never pass through product stock, so nothing is cut on approval.
 */
export function soldFromReadyGoods(order: SaleOrder): boolean {
  if (order.sale_order_type === 'store' || order.sale_order_type === 'custom') return false;
  const lines = orderLines(order);
  return lines.some((line) => line.job_order_id) && lines.every((line) => !line.product_variant_id);
}

/** Why the edit page shows a note instead of the form, read after the order's code. */
export function editRefusal(order: SaleOrder): string {
  if (order.sale_order_type === 'store') return 'เป็นใบหน้าร้าน แก้ไขไม่ได้ ยอดต้องเป็นยอดที่ลูกค้าชำระผ่านหน้าร้านเท่านั้น';
  return `อยู่สถานะ “${statusLabel(order.sale_order_status)}” แก้ไขได้เฉพาะใบที่รออนุมัติและไม่ใช่งานผลิต Custom`;
}

/** Which commands an order offers, by its status and type; the page also checks the employee's permission. */
export const allows = {
  /** Store orders are paid only by the storefront customer, so the API refuses to edit them (TASK-0340). */
  edit: (order: SaleOrder) =>
    order.sale_order_status === 'pending' && order.sale_order_type !== 'custom' && order.sale_order_type !== 'store',
  /** The API refuses to delete a store order or a custom order. */
  remove: (order: SaleOrder) =>
    order.sale_order_status === 'pending' && order.sale_order_type !== 'custom' && order.sale_order_type !== 'store',
  /** A store order is approved by the customer's payment and cancelled by its payment timeout (TASK-0341). */
  approve: (order: SaleOrder) =>
    order.sale_order_status === 'pending' && order.sale_order_type !== 'custom' && order.sale_order_type !== 'store',
  cancel: (order: SaleOrder) => order.sale_order_status === 'pending' && order.sale_order_type !== 'store',
  /**
   * A custom order is paid through its own deposit flow, not a generic receipt. A back-office order partly
   * returned is paid while it still owes (TASK-0421); `received` is the net amount when the order does not carry it.
   */
  pay: (order: SaleOrder, received?: number) =>
    order.sale_order_status === 'partially_returned'
      ? !NO_DIRECT_RETURN.includes(order.sale_order_type ?? '') && paymentState(order, received).due > 0
      : (order.sale_order_status === 'approved' || order.sale_order_status === 'partial') && order.sale_order_type !== 'custom',
  return: (order: SaleOrder) =>
    ['approved', 'partial', 'paid', 'partially_returned'].includes(order.sale_order_status) &&
    !NO_DIRECT_RETURN.includes(order.sale_order_type ?? '') &&
    orderLines(order).some((line) => returnableQty(line) > 0),
};

const moneyFormat = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatMoney(amount: number): string {
  return moneyFormat.format(Number.isFinite(amount) ? amount : 0);
}

export function formatBaht(amount: number): string {
  return `฿${formatMoney(amount)}`;
}

/** "ขนาด M · สีดำ" for a line's variant, or an empty string when it has neither. */
export function variantText(line: SaleOrderList): string {
  const size = line.productVariant?.size?.size_name;
  const color = line.productVariant?.color?.color_name;
  return [size && `ขนาด ${size}`, color && `สี${color}`].filter(Boolean).join(' · ');
}

/** TASK-0384 R7: an open Custom cancellation on a list row, in the words of the flag under its status. */
export function cancellationFlag(state: SaleOrder['open_cancellation']): string | null {
  if (state === 'pending') return 'มีคำขอยกเลิกรอพิจารณา';
  if (state === 'awaiting_refund') return 'คำขอยกเลิกอนุมัติแล้ว · รอโอนคืน';
  return null;
}

const STORE_CHECKOUT = 'Store checkout ';
const bangkokTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

export interface ListTitle {
  name: string;
  type: string;
  /** "19:01" in Thai time for a storefront checkout, so the sub line can tell its orders apart. */
  time: string | null;
}

/**
 * TASK-0384 R8: the name a list row shows. The storefront names its orders "Store checkout <ISO time>", which
 * nobody reads, so such an order shows "คำสั่งซื้อหน้าร้าน" and the time it was placed (Asia/Bangkok). The stored
 * name is unchanged, so searching for it still finds the order.
 */
export function listTitle(order: Pick<SaleOrder, 'sale_order_name' | 'sale_order_type' | 'create_date'>): ListTitle {
  const type = typeLabel(order.sale_order_type);
  if (order.sale_order_type !== 'store' || !order.sale_order_name?.startsWith(STORE_CHECKOUT)) {
    return { name: order.sale_order_name, type, time: null };
  }
  const at = order.create_date ? new Date(order.create_date) : null;
  const time = at && !Number.isNaN(at.getTime()) ? bangkokTime.format(at) : null;
  return { name: 'คำสั่งซื้อหน้าร้าน', type, time };
}

/**
 * TASK-0384 R5: which status tabs stay in the row and which wait behind "อีก N". The first `slots` tabs show;
 * a selected tab outside them takes the last slot, so the chosen tab is always in view. With the measured
 * widths, fewer slots are used until the shown tabs and the "อีก N" button fit the row.
 */
export function splitStatusTabs<K extends string>({
  keys,
  selected,
  slots,
  widths,
  available,
  moreWidth = 0,
  gap = 0,
}: {
  keys: readonly K[];
  selected: K;
  slots: number;
  widths?: number[];
  available?: number;
  moreWidth?: number;
  gap?: number;
}): { shown: K[]; hidden: K[] } {
  const split = (count: number) => {
    let shown = keys.slice(0, Math.max(1, count));
    if (!shown.includes(selected) && keys.includes(selected)) shown = [...shown.slice(0, shown.length - 1), selected];
    return { shown: keys.filter((key) => shown.includes(key)), hidden: keys.filter((key) => !shown.includes(key)) };
  };
  const measured = Boolean(widths && widths.length === keys.length && available && available > 0);
  for (let count = Math.min(slots, keys.length); count > 1; count -= 1) {
    const result = split(count);
    if (!measured) return result;
    const used =
      result.shown.reduce((sum, key) => sum + (widths as number[])[keys.indexOf(key)], 0) +
      gap * Math.max(0, result.shown.length - 1) +
      (result.hidden.length > 0 ? gap + moreWidth : 0);
    if (used <= (available as number)) return result;
  }
  return split(1);
}

/** TASK-0383 D2: the five steps of a Custom order, in the order its request moves through them. */
export const CUSTOM_STEPS = ['รับมัดจำ 20%', 'ตรวจแบบ', 'ผลิต', 'รับยอดคงเหลือ', 'ส่งเข้าหน้าจัดส่ง'] as const;

// Each request status and the step it stands at; `shipped` is past the last step.
const CUSTOM_STEP_OF = new Map<string, number>([
  ['awaiting_deposit', 0],
  ['awaiting_line_files', 1],
  ['reviewing', 1],
  ['needs_changes', 1],
  ['approved_for_production', 2],
  ['in_production', 2],
  ['produced', 3],
  ['awaiting_balance', 3],
  ['ready_to_ship', 4],
  ['shipped', CUSTOM_STEPS.length],
]);

/** The index of the current Custom step (5 = every step done), or null for a status with no step. */
export function customStep(status: string | null | undefined): number | null {
  return status ? (CUSTOM_STEP_OF.get(status) ?? null) : null;
}

/**
 * TASK-0383 review F3/F4: moves focus to what a saved action left behind. On a phone that can sit in a card folded
 * shut, where focus and the message would be lost, so a closed `<details>` around it is opened first.
 */
export function revealAndFocus(target: HTMLElement | null | undefined): void {
  if (!target) return;
  const fold = target.closest('details');
  if (fold && !fold.open) fold.open = true;
  target.focus();
}
