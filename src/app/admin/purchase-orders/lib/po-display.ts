import type { BadgeTone } from '@/components/StatusBadge';
import { PURCHASE_ORDER_STATUS_TONE } from '@/lib/status-tones';
import { calculateVatSummary, VatSummary, VatType } from '@/lib/vat';
import type { PurchaseOrder, PurchaseOrderItem } from '@/types/purchase-order';

export type PurchaseOrderStatus = PurchaseOrder['purchase_order_status'];

// Every status the API writes: draft when saved as one (TASK-0320), pending by default or once a
// draft is submitted, active on approval, partial/completed from receipts and inactive on rejection.
export const PURCHASE_ORDER_STATUS_LABELS: Record<PurchaseOrderStatus, string> = {
  draft: 'ฉบับร่าง',
  pending: 'รออนุมัติ',
  active: 'อนุมัติแล้ว · รอรับ',
  partial: 'รับบางส่วน',
  completed: 'รับครบแล้ว',
  inactive: 'ยกเลิก',
};

export function statusLabel(status: string | undefined): string {
  return (status && PURCHASE_ORDER_STATUS_LABELS[status as PurchaseOrderStatus]) || status || '-';
}

/**
 * Whether the delete command is offered: an order with receipts cannot be deleted (the API refuses), and a
 * partly or fully received order always has them. The list and the detail page use the same rule.
 */
export function deletable(status: string | undefined): boolean {
  return status !== 'partial' && status !== 'completed';
}

export function statusTone(status: string | undefined): BadgeTone {
  return (status && PURCHASE_ORDER_STATUS_TONE[status]) || 'neutral';
}

/** The API also returns how much of each line is still to receive (`purchase_order_list_balance_qty`). */
export type PurchaseOrderLine = PurchaseOrderItem & { purchase_order_list_balance_qty?: number | null };

export function orderLines(order: PurchaseOrder): PurchaseOrderLine[] {
  return (order.purchaseOrderLists ?? (order as { items?: PurchaseOrderLine[] }).items ?? []) as PurchaseOrderLine[];
}

export function lineTotal(line: PurchaseOrderItem): number {
  return Number(line.purchase_order_list_total) || Number(line.purchase_order_list_qty) * Number(line.purchase_order_list_price);
}

/** The rate an order was saved with; one saved before the API kept it uses today's setting. */
export function orderVatRate(order: PurchaseOrder, fallbackRate: number): number {
  const saved = Number(order.vat_rate);
  return order.vat_rate !== null && order.vat_rate !== undefined && Number.isFinite(saved) ? saved : fallbackRate;
}

/**
 * The API saves `purchase_order_total` as the sum of the lines before VAT and works VAT out from it,
 * so the screen does the same with the shared calculateVatSummary.
 */
export function orderVatSummary(order: PurchaseOrder, fallbackRate: number): VatSummary {
  const base = Number(order.purchase_order_total) || orderLines(order).reduce((sum, line) => sum + lineTotal(line), 0);
  return calculateVatSummary(base, (order.vat_type || 'none') as VatType, orderVatRate(order, fallbackRate));
}

const moneyFormat = new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatMoney(amount: number): string {
  return moneyFormat.format(Number.isFinite(amount) ? amount : 0);
}

export function formatBaht(amount: number): string {
  return `฿${formatMoney(amount)}`;
}

export function vatTypeText(vatType: string | undefined, rate: number): string {
  if (vatType === 'include') return `ราคารวม VAT ${rate}%`;
  if (vatType === 'exclude') return `ราคาไม่รวม VAT · แยก ${rate}%`;
  return 'ไม่คิด VAT';
}

// ---------- detail page (TASK-0385: one column, the work on top) ----------

export type StepState = 'done' | 'current' | 'todo';

export interface PoStep {
  label: string;
  /** The phone's shorter name (PoPhone). */
  short: string;
  state: StepState;
  /** Shown under a step that is done. */
  date?: string;
}

const STEP_AT: Record<string, number> = { draft: 0, pending: 1, active: 2, partial: 2, completed: 4 };

/**
 * The four steps of an order (R5): partial stays on "รับสินค้า" (PoMain); completed has every step done.
 * A cancelled order, or a status this page does not know, has none.
 */
export function orderSteps(status: string | undefined, dates: { created?: string; approved?: string } = {}): PoStep[] | null {
  if (!status || !Object.hasOwn(STEP_AT, status)) return null;
  const at = STEP_AT[status];
  const names: [string, string][] = [
    [status === 'draft' ? 'สร้างใบสั่งซื้อ (ฉบับร่าง)' : 'สร้างใบสั่งซื้อ', 'สร้าง'],
    ['อนุมัติ', 'อนุมัติ'],
    ['รับสินค้า', 'รับสินค้า'],
    ['รับครบแล้ว', 'รับครบ'],
  ];
  const known = [dates.created, dates.approved];
  return names.map(([label, short], index) => {
    const state: StepState = index < at ? 'done' : index === at ? 'current' : 'todo';
    return { label, short, state, date: state === 'done' ? known[index] : undefined };
  });
}

/** "ขั้นที่ {n} จาก 4 · {ชื่อขั้น}" above the phone's steps; the last step once every one is done. */
export function stepLine(steps: PoStep[]): string {
  const index = steps.findIndex((step) => step.state === 'current');
  const at = index === -1 ? steps.length - 1 : index;
  return `ขั้นที่ ${at + 1} จาก ${steps.length} · ${steps[at].label}`;
}

export interface ReceiveProgress {
  /** Received so far, in the unit, or the lines received in full when the units differ. */
  received: number;
  ordered: number;
  /** The unit, or "รายการ" when the lines use different units. */
  unit: string;
  multiUnit: boolean;
  /** Lines received in full, and all lines. */
  linesDone: number;
  lines: number;
}

const hasBalance = (line: PurchaseOrderLine) => line.purchase_order_list_balance_qty !== null && line.purchase_order_list_balance_qty !== undefined;

/** Received so far on a line: ordered minus what is still to receive. */
export function receivedOf(line: PurchaseOrderLine): number {
  if (!hasBalance(line)) return 0;
  return Math.max(0, Number(line.purchase_order_list_qty) - Number(line.purchase_order_list_balance_qty));
}

/** Whether every line carries its balance, so the "รับแล้ว" column and the figures can be shown. */
export function hasBalances(lines: PurchaseOrderLine[]): boolean {
  return lines.length > 0 && lines.every(hasBalance);
}

/**
 * How much of the order has been received (R3). Lines in different units cannot be added up, so then
 * it counts the lines received in full. Null when a line has no balance.
 */
export function receiveProgress(lines: PurchaseOrderLine[]): ReceiveProgress | null {
  if (!hasBalances(lines)) return null;
  const linesDone = lines.filter((line) => receivedOf(line) >= Number(line.purchase_order_list_qty)).length;
  const units = new Set(lines.map((line) => line.productUnit?.product_unit_name ?? ''));
  if (units.size === 1) {
    return {
      received: lines.reduce((sum, line) => sum + receivedOf(line), 0),
      ordered: lines.reduce((sum, line) => sum + Number(line.purchase_order_list_qty), 0),
      unit: [...units][0] || 'หน่วย',
      multiUnit: false,
      linesDone,
      lines: lines.length,
    };
  }
  return { received: linesDone, ordered: lines.length, unit: 'รายการ', multiUnit: true, linesDone, lines: lines.length };
}

/** The share received, rounded and held between 0 and 100, for the progress bar. */
export function receivePercent(progress: ReceiveProgress): number {
  if (!progress.ordered) return 0;
  return Math.round(Math.min(100, Math.max(0, (progress.received / progress.ordered) * 100)));
}

const count = (value: number) => value.toLocaleString('th-TH');

/** "ค้างรับ 40 กิโลกรัม · รับครบแล้ว 2 จาก 4 รายการ", or "ค้างรับ 2 รายการ" when the units differ. */
export function receiveNote(progress: ReceiveProgress): string {
  if (progress.multiUnit) return `ค้างรับ ${count(progress.lines - progress.linesDone)} รายการ`;
  return `ค้างรับ ${count(Math.max(0, progress.ordered - progress.received))} ${progress.unit} · รับครบแล้ว ${count(progress.linesDone)} จาก ${count(progress.lines)} รายการ`;
}

/** What a line has received, for the "รับแล้ว" cell and the phone line (R6, R8). */
export function lineReceipt(line: PurchaseOrderLine): { text: string; short: string; tone: 'success' | 'warning' | 'muted' } {
  const ordered = Number(line.purchase_order_list_qty);
  const received = receivedOf(line);
  if (received >= ordered) return { text: 'ครบ', short: 'รับครบ', tone: 'success' };
  if (received > 0) return { text: `${count(received)} / ${count(ordered)}`, short: `รับ ${count(received)}`, tone: 'warning' };
  return { text: `0 / ${count(ordered)}`, short: 'ยังไม่รับ', tone: 'muted' };
}

/** Which work card the page shows (R3, R4, R13): none for a cancelled order or an unknown status. */
export type OrderWork = 'draft' | 'pending' | 'receiving' | 'completed' | null;

export function orderWork(status: string | undefined): OrderWork {
  if (status === 'draft' || status === 'pending' || status === 'completed') return status;
  if (status === 'active' || status === 'partial') return 'receiving';
  return null;
}

export type WorkButton = 'edit' | 'submit' | 'approve' | 'receive';

/**
 * The work card's buttons, in the order a wide screen reads them (main one last). Someone who may press
 * none of them still sees the card, without a row of buttons (R13).
 */
export function workButtons(status: string | undefined, may: { edit: boolean; approve: boolean; receive: boolean }): WorkButton[] {
  const work = orderWork(status);
  if (work === 'draft') return may.edit ? ['edit', 'submit'] : [];
  if (work === 'pending') return [...(may.edit ? (['edit'] as const) : []), ...(may.approve ? (['approve'] as const) : [])];
  // D2: "รับสินค้าเข้าคลัง" opens the receive form, which takes only an active or partial order.
  if (work === 'receiving') return may.receive ? ['receive'] : [];
  return [];
}

export function receiveHref(orderId: string): string {
  return `/admin/purchase-receipt/new?po=${encodeURIComponent(orderId)}`;
}

const COMPANY_WORDS = /^(บริษัท|ห้างหุ้นส่วนจำกัด|ห้างหุ้นส่วน|หจก\.?|บจก\.?|ร้าน)\s*/;
const LETTER = /[ก-ฮA-Za-z0-9]/;

/** Two letters for the supplier's square, e.g. "ทส" for "บริษัท ไทยสตีล ซัพพลาย จำกัด". */
export function supplierInitials(name: string | undefined): string {
  const words = (name ?? '').replace(COMPANY_WORDS, '').split(/\s+/).filter(Boolean);
  const firstLetter = (word: string) => Array.from(word).find((char) => LETTER.test(char)) ?? '';
  if (words.length >= 2) return `${firstLetter(words[0])}${firstLetter(words[1])}`.toUpperCase();
  const letters = Array.from(words[0] ?? '').filter((char) => LETTER.test(char));
  return letters.slice(0, 2).join('').toUpperCase() || '-';
}
