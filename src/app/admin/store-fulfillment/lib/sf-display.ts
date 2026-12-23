import type {
  StoreCancellation,
  StoreOrderWithParcels,
  StoreParcel,
  StoreRefundPreview,
  StoreShippingChargeStatus,
} from '@/types/store-fulfillment';
import type { StoreOrderStep } from '@/lib/store-order-steps';

/**
 * TASK-0388: what the one-column order view decides, kept out of the components so it can be tested.
 * The work box is the one card under the header that says what to do next (D6).
 */
export type SfWork =
  /** A pending cancellation request: the decision holds everything else (R5). */
  | 'cancel'
  /** An approved one: its card, with the refund, takes the work box's place (D6 จ). */
  | 'refund'
  /** Paid after its time ran out: send the goods or return the money (TASK-0423). */
  | 'late'
  /** A paid delivery order: parcels recorded so far and the button for the next (R3). */
  | 'delivery'
  /** A paid pickup order not yet announced as ready (D6 ค). */
  | 'pickup-ready'
  /** A paid pickup order announced and not collected: hand it over (R4). */
  | 'pickup-handover';

export interface SfPermissions {
  canAdd: boolean;
  canEdit: boolean;
}

type OrderShape = Pick<
  StoreOrderWithParcels,
  'status' | 'fulfillmentMethod' | 'cancellation' | 'pickup' | 'items' | 'parcels'
>;

/** Which work box the order shows, or none (D6). Unknown methods and statuses show none. */
export function workKind(order: OrderShape, can: SfPermissions): SfWork | null {
  const cancellation = order.cancellation?.status;
  if (cancellation === 'pending') return 'cancel';
  if (cancellation === 'approved') return 'refund';
  if (order.status === 'awaiting_review') return can.canEdit ? 'late' : null;
  if (order.status !== 'paid') return null;
  if (order.fulfillmentMethod === 'delivery') return 'delivery';
  if (order.fulfillmentMethod !== 'pickup' || !order.pickup || !can.canEdit) return null;
  switch (order.pickup.status) {
    case 'awaiting_ready':
      return 'pickup-ready';
    case 'ready':
    case 'rescheduled':
    case 'overdue':
    case 'pending_review':
      return 'pickup-handover';
    default:
      return null;
  }
}

/** Where the cancellation card sits: in the work box while it decides the order, else the bottom row. */
export function cancellationPlace(cancellation: Pick<StoreCancellation, 'status'> | null | undefined) {
  if (!cancellation) return null;
  return cancellation.status === 'pending' || cancellation.status === 'approved' ? 'work' : 'bottom';
}

export interface SfProgress {
  purchased: number;
  /** Units already recorded in a parcel (the table's "ลงพัสดุแล้ว"). */
  recorded: number;
  remaining: number;
  /** Rounded, 0 when nothing was bought. */
  percent: number;
  /** Parcels that are not voided. */
  parcels: number;
}

export function deliveryProgress(order: Pick<StoreOrderWithParcels, 'items' | 'parcels'>): SfProgress {
  const purchased = order.items.reduce((sum, line) => sum + line.purchasedQty, 0);
  const recorded = order.items.reduce((sum, line) => sum + line.shippedQty, 0);
  const remaining = order.items.reduce((sum, line) => sum + line.remainingUnshipped, 0);
  const percent = purchased > 0 ? Math.min(100, Math.round((recorded / purchased) * 100)) : 0;
  const parcels = order.parcels.filter((parcel) => parcel.status !== 'voided').length;
  return { purchased, recorded, remaining, percent, parcels };
}

/** Every recorded parcel that still counts has left the shop (the steps' last step, TASK-0350). */
function allSent(order: Pick<StoreOrderWithParcels, 'items' | 'parcels'>): boolean {
  const live = order.parcels.filter((parcel) => parcel.status !== 'voided' && parcel.status !== 'returned');
  return (
    order.items.every((line) => line.remainingUnshipped === 0) &&
    live.length > 0 &&
    live.every((parcel) => parcel.status === 'shipped')
  );
}

/** The delivery work box's heading (D6 ก). */
export function deliveryWorkTitle(order: Pick<StoreOrderWithParcels, 'items' | 'parcels' | 'custom'>): string {
  // TASK-0459: a Custom order's request to cancel holds sending until it is decided.
  if (order.custom?.cancellationStatus === 'pending') return 'พักส่ง รอผลยกเลิก';
  if (order.items.some((line) => line.remainingUnshipped > 0)) return 'รอลงพัสดุ';
  return allSent(order) ? 'จัดส่งครบแล้ว' : 'ลงพัสดุครบแล้ว รอยืนยันจัดส่ง';
}

/** "ขั้นที่ n จาก 3 · …" on a phone: the step in hand, or the last one once all are done. */
export function currentStepLine(steps: StoreOrderStep[]): string {
  if (steps.length === 0) return '';
  let index = steps.findIndex((step) => step.state === 'now' || step.state === 'warn');
  if (index < 0) {
    const firstOpen = steps.findIndex((step) => step.state !== 'done');
    index = firstOpen < 0 ? steps.length - 1 : firstOpen;
  }
  return `ขั้นที่ ${index + 1} จาก ${steps.length} · ${steps[index].label}`;
}

/** What a pending request holds, and what rejecting it frees, by how the order leaves the shop (R5). */
export function holdText(fulfillmentMethod: string) {
  return fulfillmentMethod === 'pickup'
    ? { held: 'ระหว่างรอ การส่งมอบถูกพักไว้', ifRejected: 'ถ้าไม่อนุมัติ การพักส่งจะถูกปลด และส่งมอบต่อได้' }
    : { held: 'ระหว่างรอ การบันทึกพัสดุถูกพักไว้', ifRejected: 'ถ้าไม่อนุมัติ การพักส่งจะถูกปลด และบันทึกพัสดุต่อได้' };
}

/**
 * D7: while a request is pending the API refuses dispatch, so "ยืนยันจัดส่งแล้ว" gives way to the
 * hold; voiding, holding and editing the address stay, because a prepared parcel must be voided
 * before an approval can go through.
 */
export function parcelDispatchHeld(
  cancellationStatus: string | null | undefined,
  parcelStatus: StoreParcel['status'],
): boolean {
  return cancellationStatus === 'pending' && (parcelStatus === 'preparing' || parcelStatus === 'held');
}

export function formatBaht(amount: number): string {
  return `฿${amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface SfRefundCopy {
  /** The "ถ้าอนุมัติ" sentence. */
  ifApproved: string;
  /** null: no preview, so no figure is shown (D9). */
  total: string | null;
  /** The split, only when shipping was paid on its own. */
  split: { order: string; shipping: string } | null;
  /** The refund line of the confirm dialog, without the "ผลการคืนเงิน…" tail. */
  confirmLine: string;
}

/** R5/R6: the refund an approval would make, worded by the channel the money goes back through (D9). */
export function refundCopy(preview: StoreRefundPreview | null | undefined): SfRefundCopy {
  if (!preview) {
    return {
      ifApproved: 'ระบบคืนเต็มจำนวนที่รับจริงตามช่องทางที่ลูกค้าชำระ ยอดและผลแสดงในการ์ดหลังอนุมัติ',
      total: null,
      split: null,
      confirmLine: 'คืนเงินเต็มจำนวนที่รับจริงตามช่องทางที่ลูกค้าชำระ',
    };
  }
  const parts = [preview.order, ...preview.shipping];
  const owed = parts.filter((part) => part.amount > 0);
  const channels = new Set((owed.length > 0 ? owed : parts).map((part) => part.channel));
  const total = formatBaht(preview.total);
  let ifApproved: string;
  let how: string;
  if (channels.size > 1) {
    ifApproved = 'ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวน ส่วนที่ชำระด้วยพร้อมเพย์ร้านต้องโอนคืน';
    how = 'ตามช่องทางที่ชำระ';
  } else if (channels.has('manual_transfer')) {
    ifApproved = 'ยกเลิกทั้งคำสั่งซื้อ และร้านต้องโอนคืนเต็มจำนวนเข้าบัญชีลูกค้า';
    how = 'โดยร้านโอนคืน';
  } else {
    ifApproved = 'ยกเลิกทั้งคำสั่งซื้อ และคืนเงินเต็มจำนวนผ่านผู้ให้บริการชำระเงิน';
    how = 'ผ่านผู้ให้บริการชำระเงิน';
  }
  const shipping = preview.shipping.reduce((sum, part) => sum + part.amount, 0);
  return {
    ifApproved,
    total,
    split:
      preview.shipping.length > 0
        ? { order: formatBaht(preview.order.amount), shipping: formatBaht(shipping) }
        : null,
    confirmLine: `คืนเงินเต็มจำนวน ${total} ${how}`,
  };
}

/** R11: where focus lands after a save, once the order has been read again. */
export type SfFocusTarget = 'cancellation' | 'parcels' | 'header';

const chargeMetaLabels: Record<StoreShippingChargeStatus, string> = {
  awaiting_payment: 'รอลูกค้าชำระ',
  paid: 'ชำระแล้ว',
  pending_review: 'รอพิจารณา',
  void: 'ไม่ต้องชำระแล้ว',
};

/**
 * R10 (review F6): what the conversion card says beside its title, all a shut card shows on a
 * phone: the latest shipping charge, else that the conversion went out free, else that it can
 * still be made.
 */
export function conversionMeta(
  order: Pick<StoreOrderWithParcels, 'conversion' | 'shippingCharges'>,
  convertible: boolean,
): string | undefined {
  const latest = order.shippingCharges.reduce<StoreOrderWithParcels['shippingCharges'][number] | null>(
    (last, charge) => (!last || charge.issuedAt >= last.issuedAt ? charge : last),
    null,
  );
  if (latest) return `${chargeMetaLabels[latest.status] ?? latest.status} ${latest.amount} บาท`;
  if (order.conversion) return 'ส่งฟรี';
  if (convertible) return 'ลูกค้าพลาดนัด เปลี่ยนเป็นจัดส่งได้';
  return undefined;
}
