export type StoreParcelStatus =
  | 'preparing'
  | 'held'
  | 'shipped'
  // Recorded by mistake and undone before it shipped. Staff see it so the
  // correction stays visible; customers never do.
  | 'voided'
  // Shipped, then came back to the shop (TASK-0037). Its quantities were
  // given back, so the resend is a new parcel.
  | 'returned';

export interface StoreOrderLine {
  saleOrderListId: string;
  productVariantId: string | null;
  productName: string;
  purchasedQty: number;
  shippedQty: number;
  remainingUnshipped: number;
}

export interface StoreParcelItem {
  productName: string;
  quantity: number;
}

export interface StoreParcel {
  parcelId: string;
  carrierName: string;
  trackingNumber: string;
  status: StoreParcelStatus;
  recipientName: string;
  recipientPhone: string;
  addressLine1: string | null;
  addressLine2: string | null;
  district: string | null;
  province: string | null;
  postalCode: string | null;
  createdAt: string;
  shippedAt: string | null;
  returnedAt: string | null;
  // Staff-only notes recorded with a return.
  returnReason?: string | null;
  returnContactOutcome?: 'reached' | 'unreachable' | 'other' | null;
  returnContactNote?: string | null;
  voidReason?: string | null;
  items: StoreParcelItem[];
}

// Shipping owed after a pickup order became a delivery or a parcel came back
// (TASK-0037). pending_review is derived by the API once the one-month hold
// has run out; nothing happens to the order by itself.
export type StoreShippingChargeStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'pending_review'
  // No longer owed: the order's cancellation was approved.
  | 'void';

// One shipping payment the gateway confirmed. `excess` means it is not the
// payment that settled its charge (paid twice, or after the charge was
// voided); staff may refund those on their own.
export interface StoreShippingPayment {
  gatewayChargeId: string;
  paymentMethod: 'promptpay' | 'card';
  amount: string;
  paidAt: string | null;
  excess: boolean;
  refund: StoreRefund | null;
}

export interface StoreShippingCharge {
  shippingChargeId: string;
  reason: 'conversion' | 'return';
  amount: string;
  status: StoreShippingChargeStatus;
  issuedAt: string;
  paidAt: string | null;
  parcelId: string | null;
  issuedBy: string;
  holdUntil: string;
  paidBy: string | null;
}

export interface StoreDeliveryConversion {
  convertedAt: string;
  convertedBy: string;
  note: string | null;
}

export interface StoreOrderDefaultAddress {
  recipientName: string | null;
  recipientPhone: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  district: string | null;
  province: string | null;
  postalCode: string | null;
}

export type StorePickupStatus =
  | 'awaiting_ready'
  | 'ready'
  | 'rescheduled'
  | 'overdue'
  | 'pending_review'
  | 'picked_up';

export interface PickupContactLogEntry {
  logId: string;
  actorId: string;
  channel: string;
  outcome: string;
  note: string | null;
  createdAt: string;
}

export interface StorePickup {
  status: StorePickupStatus;
  readyAt: string | null;
  dueAt: string | null;
  holdUntil: string | null;
  secondAppointmentAt: string | null;
  secondAppointmentNote: string | null;
  pickedUpAt: string | null;
  recipientName: string | null;
  contactLog: PickupContactLogEntry[];
}

export type StoreRefundStatus =
  | 'pending'
  | 'processing'
  | 'confirmed'
  | 'failed';

export interface StoreRefund {
  refundId: string;
  status: StoreRefundStatus;
  // 'shipping': a shipping payment returned through its own charge.
  // 'return': the price of goods returned after receipt (TASK-0109).
  kind?: 'order' | 'shipping' | 'return';
  // True when the provider has returned the money but the order has not been
  // reversed locally yet, so staff can finish that step. Derived by the API
  // from the refund and the order, never stored.
  reversalPending?: boolean;
  // Whether another attempt would actually do something now. The API owns
  // this rule because it is the same one its claim applies: an attempt in
  // flight holds a short lease, and an attempt that died leaves a lease that
  // has aged out and must be pickable up again.
  retryAvailable?: boolean;
  // How this refund is meant to be paid back. 'manual_transfer' means the
  // gateway cannot return this money (PromptPay) and the shop transfers it.
  refundChannel?: 'gateway' | 'manual_transfer';
  manualRefundRequired?: boolean;
  // Where a transfer goes: stated for this refund on the tracking page, or
  // with the cancellation request. Staff-only.
  refundAccount?: StoreRefundAccount | null;
  // A transfer is due but the customer has not stated an account yet; it
  // cannot be recorded until they do (TASK-0037).
  accountRequired?: boolean;
  manualReference?: string | null;
  manualTransferredAt?: string | null;
  amount: number;
  confirmedAmount: number | null;
  confirmedAt: string | null;
  gatewayChargeId: string | null;
  gatewayRefundId: string | null;
  failureReason: string | null;
  attempts: number;
}

export type StoreCancellationStatus = 'pending' | 'approved' | 'rejected';

export interface StoreCancellation {
  requestId: string;
  status: StoreCancellationStatus;
  reason: string;
  // 'employee': staff returned a payment made after the order's time ran out (TASK-0423).
  requestedBy: 'customer' | 'guest' | 'employee';
  decisionNote: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  createdAt: string;
  refund: StoreRefund | null;
  // TASK-0037: each shipping payment the cancellation returns.
  shippingRefunds?: StoreRefund[];
  refundAccount?: StoreRefundAccount | null;
  // TASK-0389: while the request is pending, what approving it would refund
  // and how; null once decided (the refunds above then carry the figures).
  refundPreview?: StoreRefundPreview | null;
}

export interface StoreRefundPreview {
  order: { amount: number; channel: 'gateway' | 'manual_transfer' };
  shipping: { amount: number; channel: 'gateway' | 'manual_transfer' }[];
  total: number;
}

export interface DecideCancellationDto {
  decision: 'approve' | 'reject';
  note?: string;
}

/** The payment an `awaiting_review` order waits on (TASK-0423). `paidAt` is null when the provider gave no time. */
export interface StoreLatePayment {
  amount: number;
  paidAt: string | null;
  paymentMethod: 'promptpay' | 'card';
  why: 'late' | 'sold_out' | 'time_unknown';
}

export interface DecideLatePaymentDto {
  decision: 'fulfil' | 'refund';
  note?: string;
}

export interface RecordManualRefundDto {
  reference: string;
  amount: number;
  transferred_at: string;
}

// Where the shop must transfer a refund it cannot make through the gateway,
// as the customer stated it. Staff-only; never part of a customer projection.
export interface StoreRefundAccount {
  name: string | null;
  bank: string | null;
  number: string | null;
}

// TASK-0038: a customer's full tax invoice request. Staff issue the
// document themselves from these details.
export interface StoreTaxInvoiceRequest {
  storeOrderId: string;
  buyerName: string;
  buyerAddress: string | null;
  buyerTaxId: string;
  branchType: 'head_office' | 'branch';
  branchCode: string | null;
  requestedStage: 'checkout' | 'after_payment';
  requestedAt: string;
}

export interface StoreTaxInvoiceRequestListItem extends StoreTaxInvoiceRequest {
  orderStatus: string;
}

/**
 * TASK-0436: a shipping charge paid by card whose outcome the system cannot
 * settle by itself. The customer cannot pay that charge until staff close it.
 */
export interface StoreHeldCardRequest {
  requestId: string;
  storeOrderId: string;
  saleOrderCode: string | null;
  /** Which payment the request is for: the order's own (TASK-0446) or a shipping charge (TASK-0436). */
  scope: 'order' | 'shipping';
  /** What the charge must be, in baht: the order's amount or the shipping charge's. */
  amount: number;
  /** What to search the Omise dashboard by: the order id, or the shipping charge id. */
  searchKey: string;
  /** The order's status, on an order's row (D7); null on a shipping row. */
  orderStatus: 'awaiting_payment' | 'paid' | 'expired' | 'awaiting_review' | 'cancelled' | null;
  /** Null on an order's row. */
  shippingChargeId: string | null;
  shippingAmount: number | null;
  shippingStatus: string | null;
  createdAt: string;
  /**
   * `amount_mismatch`: Omise holds a charge of another amount under it; `refunded`: one of the right amount,
   * refunded; `already_paid`: one of the order's amount on an order paid another way; `order_not_payable`: an
   * order's request listed once the order no longer awaits payment; `card_payments_off`: listed at once because the
   * shop takes no cards, so the customer cannot retry it (TASK-0489); otherwise older than the 6-hour retry window.
   */
  reason: 'amount_mismatch' | 'refunded' | 'already_paid' | 'order_not_payable' | 'card_payments_off' | 'past_trusted_time';
  providerCheckedAt: string | null;
  providerCheck: 'not_found' | 'amount_mismatch' | 'refunded' | 'already_paid' | null;
  providerChargeId: string | null;
}

/**
 * TASK-0492: a payment that took another amount than was owed and is not known to be back with the customer. The
 * customer cannot pay again until it is: a card one closes by itself once refunded in full in Omise, a PromptPay one
 * once staff record the transfer. TASK-0486: also a second payment of an order already paid, which closes the same way.
 */
export interface StoreAmountMismatch {
  attemptId: string;
  /**
   * `duplicate`: a second payment of an order already paid (TASK-0486). `order_purged`: paid after the unpaid order was
   * deleted (TASK-0493). Both close by the same rules. Absent from an older API, which lists `amount` only.
   */
  kind?: 'amount' | 'duplicate' | 'order_purged';
  storeOrderId: string;
  saleOrderCode: string | null;
  scope: 'order' | 'shipping';
  orderStatus: 'awaiting_payment' | 'paid' | 'expired' | 'awaiting_review' | 'cancelled';
  method: 'promptpay' | 'card';
  /** What was owed, in baht. */
  amount: number;
  /** What was taken, in baht; null when the system does not know it. */
  chargedAmount: number | null;
  chargeId: string;
  createdAt: string;
  checkedAt: string | null;
  /**
   * Only the shop's own transfer can return it: PromptPay, or a card charge past Omise's refund time (TASK-0498).
   * Absent from an API before that Task, which records transfers for PromptPay only and closes nothing.
   */
  shopReturns?: boolean;
  /**
   * Closed by staff without returning the money: `amount` is what the shop still held then, null when not known in
   * baht; `by` is null when the employee's name is gone.
   */
  closed?: { at: string; by: string | null; reason: string; amount: number | null } | null;
}

/** `linked`: the fresh search found the charge, so it was settled instead of closed. */
export interface CloseHeldCardRequestResult {
  outcome: 'closed' | 'linked';
}

export interface StoreTaxInvoiceRequestList {
  data: StoreTaxInvoiceRequestListItem[];
  meta: { total: number; page: number; limit: number; last_page: number };
}

// TASK-0088: the staff list of Store orders. Only what a row needs; the
// address, bank details and tax id stay on the order's own page.
export type StoreOrderListStatus =
  | 'awaiting_payment'
  | 'paid'
  | 'expired'
  | 'awaiting_review'
  | 'cancelled';

export interface StoreOrderListItem {
  storeOrderId: string;
  saleOrderCode: string | null;
  // The sale order's code before the TASK-0112 renumbering, if it had another.
  legacySaleOrderCode: string | null;
  createdAt: string;
  name: string | null;
  phone: string | null;
  customerType: 'member' | 'guest';
  // The member deleted the account; the order keeps its name, address and phone (TASK-0449).
  customerAccountDeleted: boolean;
  fulfillmentMethod: 'delivery' | 'pickup';
  status: StoreOrderListStatus;
  // The order total, shipping included.
  total: number;
  // The Custom request (CU code) the order was opened from; null for a Store order.
  customRequestCode: string | null;
}

export interface StoreOrderList {
  data: StoreOrderListItem[];
  meta: { total: number; page: number; limit: number; last_page: number };
}

export type StoreOrderQueue =
  | 'to_ship'
  | 'to_pickup'
  | 'to_review'
  | 'cancellations_to_decide'
  | 'refunds_unfinished';

// What staff chose; an empty string is "not chosen" and is never sent.
export interface StoreOrderListFilters {
  search: string;
  status: StoreOrderListStatus | '';
  fulfillmentMethod: 'delivery' | 'pickup' | '';
  // TASK-0351: one work queue, or none.
  queue: StoreOrderQueue | '';
  // Calendar days as `YYYY-MM-DD`, both included.
  dateFrom: string;
  dateTo: string;
}

// TASK-0109: goods returned after receipt (R11, owner 2026-10-02).
export type StoreReturnReason = 'defective' | 'incomplete' | 'wrong_item';

export interface StoreReturnLine {
  saleOrderListId: string;
  productName: string;
  // VAT-inclusive line price; a refund is this times the quantity returned.
  unitPrice: number;
  purchasedQty: number;
  // Shipped in a parcel, or handed over at the shop.
  deliveredQty: number;
  returnedQty: number;
  returnableQty: number;
}

export interface StoreReturnRecord {
  returnId: string;
  // A Custom return is stored as 'defective' or, for goods not made as the
  // approved design, 'wrong_item' (TASK-0217).
  reason: StoreReturnReason;
  note: string | null;
  // Custom only: whether the goods came back. Null for a Store return.
  goodsReturned?: boolean | null;
  createdBy: string;
  createdAt: string;
  items: {
    productName: string;
    quantity: number;
    unitPrice: number;
    restocked: boolean;
  }[];
  // Null when there was nothing to pay back.
  refund: StoreRefund | null;
}

export interface StoreReturns {
  // TASK-0217: set for a Custom order. The whole order is returned once and
  // everything received is refunded by a transfer the shop makes.
  custom?: { canReturn: boolean; returned: boolean; refundAmount: number } | null;
  lines: StoreReturnLine[];
  // When goods reached the customer, as far as the system knows: a parcel's
  // dispatch date or the pickup handover. Staff judge the 30 days by these.
  receivedDates: { source: 'parcel' | 'pickup'; date: string }[];
  returns: StoreReturnRecord[];
}

export interface CreateStoreReturnDto {
  return_reference: string;
  reason: StoreReturnReason;
  note?: string;
  items: { sale_order_list_id: string; quantity: number; restock: boolean }[];
}

// TASK-0217: a Custom order returned after delivery. No lines and no amount:
// the API returns the whole order and works the refund out.
export type CustomReturnReason = 'defective' | 'not_as_approved';

export interface CreateCustomReturnDto {
  return_reference: string;
  reason: CustomReturnReason;
  note?: string;
  goods_returned: boolean;
  // The customer's account for the transfer: all three or none.
  refund_account_name?: string;
  refund_account_bank?: string;
  refund_account_number?: string;
}

export interface StoreOrderWithParcels {
  storeOrderId: string;
  createdAt: string;
  // The order total, shipping at checkout included.
  total: number;
  // TASK-0352: who it is for, as the order list names them. Staff only.
  customerName: string | null;
  customerPhone: string | null;
  customerType: 'member' | 'guest';
  // The member deleted the account; the order keeps its name, address and phone (TASK-0449).
  customerAccountDeleted: boolean;
  // The sale order's code, what the order is called on screen (ADR-0001).
  saleOrderCode: string;
  status: string;
  fulfillmentMethod: 'delivery' | 'pickup';
  // Present for pickup orders, and kept for one converted to delivery.
  pickup: StorePickup | null;
  conversion: StoreDeliveryConversion | null;
  shippingCharges: StoreShippingCharge[];
  shippingPayments?: StoreShippingPayment[];
  // Present once the customer has asked to cancel; null until then.
  cancellation: StoreCancellation | null;
  returns: StoreReturns;
  taxInvoice: StoreTaxInvoiceRequest | null;
  // Set when the order ships a Custom request; the API then refuses
  // cancellation here, takes a goods return only through the Custom route
  // (TASK-0217), and a returned parcel owes no shipping.
  custom: {
    requestCode: string;
    requestId: string;
    saleOrderId: string;
    /** TASK-0459: its cancellation, filed on the request; a pending one holds the parcels. */
    cancellationStatus?: 'pending' | 'approved' | null;
  } | null;
  items: StoreOrderLine[];
  parcels: StoreParcel[];
  defaultAddress: StoreOrderDefaultAddress | null;
}

export interface CreateParcelDto {
  carrier_name: string;
  tracking_number: string;
  items: { sale_order_list_id: string; quantity: number }[];
  recipient_name?: string;
  recipient_phone?: string;
  address_line1?: string;
  address_line2?: string;
  district?: string;
  province?: string;
  postal_code?: string;
}

export interface EditParcelAddressDto {
  recipient_name: string;
  recipient_phone: string;
  address_line1: string;
  address_line2?: string;
  district: string;
  province: string;
  postal_code: string;
  reason: string;
}

export interface SecondAppointmentDto {
  scheduled_at: string;
  note?: string;
}

export interface PickupContactLogDto {
  channel: 'phone' | 'email' | 'in_person' | 'other';
  outcome: 'reached' | 'unreachable' | 'other';
  note?: string;
}

export interface ConvertToDeliveryDto {
  recipient_name: string;
  recipient_phone: string;
  address_line1: string;
  address_line2?: string;
  district: string;
  province: string;
  postal_code: string;
  note?: string;
}

export interface RecordParcelReturnDto {
  reason: string;
  contact_outcome: 'reached' | 'unreachable' | 'other';
  contact_note?: string;
}

export interface HandoverDto {
  phone: string;
  recipient_name: string;
}

export interface ParcelAddressHistoryEntry {
  historyId: string;
  actorId: string;
  reason: string;
  previousAddress: Record<string, string | null>;
  nextAddress: Record<string, string | null>;
  createdAt: string;
}
