import { formatThaiDate, formatThaiDateTime } from '@/lib/date-format';
import { STORE_ORDER_METHOD_LABELS, STORE_ORDER_STATUS_LABELS } from '@/lib/store-order-list';
import type { GuestCopyCustomRequest, GuestCopyOrder, GuestDataCopy, RecipientDataCopy } from '@/types/data-request';

export interface CopySection {
  title: string;
  /** One group of label and value per record; none reads "ไม่มีข้อมูล". */
  groups: { label: string; value: string }[][];
}

// The words of the order page's own cards, so staff read the customer what that page says.
const PARCEL_STATUS: Record<string, string> = {
  preparing: 'กำลังเตรียม',
  held: 'พักส่ง',
  shipped: 'จัดส่งแล้ว',
  returned: 'ตีกลับ',
};
const PAYMENT_METHOD: Record<string, string> = { promptpay: 'พร้อมเพย์', card: 'บัตร' };
const PAYMENT_STATUS: Record<string, string> = {
  pending: 'รอผลการชำระ',
  successful: 'ชำระแล้ว',
  failed: 'ไม่สำเร็จ',
  expired: 'หมดเวลา',
};
const CHARGE_REASON: Record<string, string> = {
  conversion: 'เปลี่ยนจากรับที่ร้านเป็นจัดส่ง',
  return: 'ส่งใหม่หลังพัสดุตีกลับ',
};
const CHARGE_STATUS: Record<string, string> = {
  awaiting_payment: 'รอลูกค้าชำระ',
  paid: 'ชำระแล้ว',
  void: 'ไม่ต้องชำระแล้ว',
};
const RETURN_REASON: Record<string, string> = {
  defective: 'สินค้าชำรุด',
  incomplete: 'สินค้าไม่สมบูรณ์',
  wrong_item: 'สินค้าไม่ตรงตามที่สั่ง',
};
const CANCELLATION_STATUS: Record<string, string> = {
  pending: 'รอพิจารณา',
  approved: 'อนุมัติยกเลิก',
  rejected: 'ไม่อนุมัติ',
};
const REQUESTED_BY: Record<string, string> = { customer: 'ลูกค้า', guest: 'ลูกค้า', employee: 'ร้าน' };
const REFUND_KIND: Record<string, string> = {
  order: 'คำสั่งซื้อ',
  shipping: 'ค่าจัดส่งเพิ่ม',
  return: 'สินค้าที่คืน',
  custom: 'งาน Custom',
};
const REFUND_STATUS: Record<string, string> = {
  pending: 'ยังไม่เสร็จ',
  processing: 'ยังไม่เสร็จ',
  confirmed: 'คืนเงินสำเร็จ',
  failed: 'คืนเงินไม่สำเร็จ',
};
const REFUND_CHANNEL: Record<string, string> = { gateway: 'คืนผ่านช่องทางที่ชำระ', manual_transfer: 'โอนเข้าบัญชี' };
const CUSTOM_STATUS: Record<string, string> = {
  awaiting_deposit: 'รอมัดจำ',
  awaiting_line_files: 'รอไฟล์จาก LINE',
  reviewing: 'กำลังตรวจ',
  needs_changes: 'ขอให้แก้',
  approved_for_production: 'อนุมัติผลิตแล้ว',
  in_production: 'กำลังผลิต',
  produced: 'ผลิตเสร็จแล้ว',
  awaiting_balance: 'รอชำระส่วนที่เหลือ',
  ready_to_ship: 'พร้อมส่ง',
  shipped: 'จัดส่งแล้ว',
  cancelled: 'ยกเลิกแล้ว',
};
const CUSTOM_PAYMENT: Record<string, string> = { deposit: 'มัดจำ', balance: 'ส่วนที่เหลือ' };

const say = (labels: Record<string, string>, value: string) => labels[value] ?? value;
const baht = (amount: number) =>
  `฿${new Intl.NumberFormat('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)}`;
const join = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(' ');

type Pair = [label: string, value: string | null | undefined | false];
/** Leaves out what the order does not hold. */
const rows = (...pairs: Pair[]) => pairs.flatMap(([label, value]) => (value ? [{ label, value }] : []));

type Address = Pick<
  GuestCopyOrder,
  'recipientName' | 'recipientPhone' | 'addressLine1' | 'addressLine2' | 'district' | 'province' | 'postalCode'
>;
const place = (from: Address) =>
  join(from.addressLine1, from.addressLine2, from.district, from.province, from.postalCode);
const recipient = (from: Address): Pair[] => [
  ['ผู้รับ', from.recipientName],
  ['เบอร์ผู้รับ', from.recipientPhone],
  ['ที่อยู่จัดส่ง', place(from)],
];
const former = (from: Address) => join(from.recipientName, from.recipientPhone, place(from));
const lines = (items: { productName: string; quantity: number }[]) =>
  items.map((item) => `${item.productName} ${item.quantity} ชิ้น`).join('\n');
const account = (from: { bank: string; lastDigits: string | null } | null) =>
  from && join(from.bank, from.lastDigits && `ลงท้าย ${from.lastDigits}`);

const orderRows = (order: GuestCopyOrder) =>
  rows(
    ['เลขคำสั่งซื้อ', order.saleOrderCode],
    ['สั่งเมื่อ', formatThaiDateTime(order.createdAt)],
    ['สถานะ', say(STORE_ORDER_STATUS_LABELS, order.status)],
    ['เบอร์ผู้สั่ง', order.guestPhone],
    ['เพิ่มเข้าบัญชีเมื่อ', order.linkedToAccountAt && formatThaiDateTime(order.linkedToAccountAt)],
    ['วิธีรับ', say(STORE_ORDER_METHOD_LABELS, order.fulfillmentMethod)],
    ...recipient(order),
    [
      'สินค้า',
      order.items
        .map(
          (item) => `${item.productName} ${item.quantity} ชิ้น ชิ้นละ ${baht(item.unitPrice)} รวม ${baht(item.lineTotal)}`,
        )
        .join('\n'),
    ],
    ['ค่าสินค้า', baht(order.subtotal)],
    ['ค่าจัดส่ง', baht(order.shippingFee)],
    ['ยอดรวม', baht(order.total)],
    ['พร้อมรับที่ร้าน', order.pickup?.readyAt && formatThaiDateTime(order.pickup.readyAt)],
    ['ครบกำหนดรับ', order.pickup?.dueAt && formatThaiDate(order.pickup.dueAt)],
    ['นัดรับครั้งที่สอง', order.pickup?.secondAppointmentAt && formatThaiDateTime(order.pickup.secondAppointmentAt)],
    [
      'รับสินค้า',
      order.pickup?.pickedUpAt && join(formatThaiDateTime(order.pickup.pickedUpAt), order.pickup.recipientName),
    ],
    ['เปลี่ยนเป็นจัดส่ง', order.deliveryConversion && formatThaiDateTime(order.deliveryConversion.convertedAt)],
    ['ที่อยู่เดิม', order.deliveryConversion?.previousAddress && former(order.deliveryConversion.previousAddress)],
  );

const paymentRows = (order: GuestCopyOrder) => [
  ...order.payments.map((payment) =>
    rows(
      [
        payment.paidFor === 'shipping' ? 'ชำระค่าจัดส่งเพิ่ม' : 'ชำระค่าคำสั่งซื้อ',
        join(
          say(PAYMENT_METHOD, payment.method),
          payment.cardBrand,
          payment.cardLastDigits && `ลงท้าย ${payment.cardLastDigits}`,
          baht(payment.amount),
        ),
      ],
      ['ผล', join(say(PAYMENT_STATUS, payment.status), formatThaiDateTime(payment.paidAt ?? payment.createdAt))],
    ),
  ),
  ...order.shippingCharges.map((charge) =>
    rows(
      ['ค่าจัดส่งที่เรียกเก็บเพิ่ม', join(baht(charge.amount), say(CHARGE_STATUS, charge.status))],
      ['เหตุผล', say(CHARGE_REASON, charge.reason)],
      ['เรียกเก็บเมื่อ', formatThaiDateTime(charge.issuedAt)],
      ['ชำระเมื่อ', charge.paidAt && formatThaiDateTime(charge.paidAt)],
      ['ยกเลิกเมื่อ', charge.voidedAt && formatThaiDateTime(charge.voidedAt)],
    ),
  ),
];

const customPaymentRows = (request: GuestCopyCustomRequest) =>
  request.payments.map((payment) =>
    rows(
      [say(CUSTOM_PAYMENT, payment.kind), baht(payment.amount)],
      ['บันทึกเมื่อ', formatThaiDateTime(payment.recordedAt)],
    ),
  );

const parcelRows = (order: GuestCopyOrder) =>
  order.parcels.map((parcel) =>
    rows(
      ['ขนส่ง', join(parcel.carrierName, parcel.trackingNumber)],
      ['สถานะ', say(PARCEL_STATUS, parcel.status)],
      ['ส่งเมื่อ', parcel.shippedAt && formatThaiDateTime(parcel.shippedAt)],
      ['ตีกลับเมื่อ', parcel.returnedAt && formatThaiDateTime(parcel.returnedAt)],
      ...recipient(parcel),
      ['สินค้า', lines(parcel.items)],
      [
        'ที่อยู่เดิม',
        parcel.previousAddresses
          .map((change) => `${former(change)} (เปลี่ยนเมื่อ ${formatThaiDateTime(change.changedAt)})`)
          .join('\n'),
      ],
    ),
  );

const customRows = (request: GuestCopyCustomRequest) => [
  rows(
    ['รหัสคำขอ', request.requestCode],
    ['เลขคำสั่งซื้อ', request.saleOrderCode],
    ['ส่งเมื่อ', formatThaiDateTime(request.createdAt)],
    ['สถานะ', say(CUSTOM_STATUS, request.status)],
    ['ผู้สั่ง', join(request.buyerName, request.buyerPhone)],
    ...recipient(request),
    ['หมายเหตุ', request.note],
  ),
  ...request.revisions.map((revision) =>
    rows(
      ['แบบครั้งที่', `${revision.revision} ส่งเมื่อ ${formatThaiDateTime(revision.createdAt)}`],
      ...revision.items.flatMap((item): Pair[] => [
        [
          'สินค้า',
          `${item.templateName} ${item.quantity} ${item.saleUnit} ${item.saleUnit}ละ ${baht(item.unitPrice)} รวม ${baht(item.lineTotal)}`,
        ],
        ['ตัวเลือก', item.options.map((option) => `${option.group}: ${option.value}`).join('\n')],
        ['ข้อความและไฟล์ในแบบ', item.layers.flatMap((layer) => layer.text || layer.fileName || []).join('\n')],
      ]),
      ['ค่าสินค้า', baht(revision.subtotal)],
      ['ค่าจัดส่ง', baht(revision.shippingFee)],
      ['ยอดรวม', baht(revision.total)],
      ['มัดจำที่ต้องชำระ', baht(revision.depositRequired)],
    ),
  ),
];

const recipientRows = (order: RecipientDataCopy['orders'][number]) =>
  rows(
    ['เลขคำสั่งซื้อ', order.saleOrderCode],
    ['สั่งเมื่อ', formatThaiDateTime(order.createdAt)],
    ['วิธีรับ', say(STORE_ORDER_METHOD_LABELS, order.fulfillmentMethod)],
    ...recipient(order),
    ['สินค้า', lines(order.items)],
  );

/**
 * An order's data as staff read it out over the phone, in the order the customer would ask. Left out on
 * purpose: `formatVersion`, `issuedAt`, a Custom request's `updatedAt`, a parcel's `createdAt`, when a payment
 * that went through was started, the fonts, colours, positions, file types and sizes of a design, and the order
 * and request codes repeated on a tax invoice, a cancellation (with its `kind`) and a refund: one order's copy,
 * whose codes are read out first.
 */
export function guestCopySections(copy: GuestDataCopy | RecipientDataCopy): CopySection[] {
  if (copy.scope === 'recipient') return [{ title: 'ผู้รับและสินค้า', groups: copy.orders.map(recipientRows) }];
  const { orders } = copy;
  return [
    ...(orders.length ? [{ title: 'คำสั่งซื้อ', groups: orders.map(orderRows) }] : []),
    ...(copy.customRequests.length ? [{ title: 'คำขอ Custom', groups: copy.customRequests.flatMap(customRows) }] : []),
    {
      title: 'การชำระเงิน',
      groups: [...orders.flatMap(paymentRows), ...copy.customRequests.flatMap(customPaymentRows)],
    },
    { title: 'พัสดุ', groups: orders.flatMap(parcelRows) },
    {
      title: 'ใบกำกับภาษี',
      groups: copy.taxInvoiceRequests.map((request) =>
        rows(
          ['ชื่อผู้ซื้อ', request.buyerName],
          ['ที่อยู่', request.buyerAddress],
          ['เลขผู้เสียภาษี', request.buyerTaxId],
          ['สาขา', request.buyerBranchType === 'head_office' ? 'สำนักงานใหญ่' : join('สาขา', request.buyerBranchCode)],
          ['ขอเมื่อ', formatThaiDateTime(request.createdAt)],
        ),
      ),
    },
    {
      title: 'การยกเลิก คืนสินค้า และเงินคืน',
      groups: [
        ...copy.cancellationRequests.map((request) =>
          rows(
            ['ขอยกเลิกเมื่อ', formatThaiDateTime(request.createdAt)],
            ['ผู้ขอ', say(REQUESTED_BY, request.requestedBy)],
            ['เหตุผล', request.reason],
            ['ผล', say(CANCELLATION_STATUS, request.status)],
            ['ตัดสินเมื่อ', request.decidedAt && formatThaiDateTime(request.decidedAt)],
            ['ร้านตอบ', request.decisionNote],
            ['บัญชีรับเงินคืน', account(request.refundAccount)],
          ),
        ),
        ...orders.flatMap((order) =>
          order.returns.map((item) =>
            rows(
              ['คืนสินค้าเมื่อ', formatThaiDateTime(item.createdAt)],
              ['เหตุผล', say(RETURN_REASON, item.reason)],
              ['สินค้า', lines(item.items)],
            ),
          ),
        ),
        ...copy.refunds.map((refund) =>
          rows(
            ['เงินคืน', join(say(REFUND_KIND, refund.kind), say(REFUND_STATUS, refund.status))],
            ['ยอดที่ขอคืน', baht(refund.amount)],
            ['ยอดที่คืนแล้ว', refund.confirmedAmount !== null && baht(refund.confirmedAmount)],
            ['ขอคืนเมื่อ', formatThaiDateTime(refund.createdAt)],
            ['วิธีคืน', say(REFUND_CHANNEL, refund.channel)],
            ['คืนเมื่อ', refund.confirmedAt && formatThaiDateTime(refund.confirmedAt)],
            ['บัญชีรับเงินคืน', account(refund.refundAccount)],
          ),
        ),
      ],
    },
  ];
}
