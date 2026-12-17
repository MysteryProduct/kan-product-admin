import type { BadgeTone } from '@/components/StatusBadge';
import type { ContactRequestStatus } from '@/types/contact-request';
import type { DataRequestOutcome, DataRequestStatus } from '@/types/data-request';
import type { InvoiceSupplierStatus } from '@/types/invoice-supplier';
import type {
  StoreCancellationStatus,
  StoreOrderListStatus,
  StoreParcel,
  StorePickupStatus,
} from '@/types/store-fulfillment';

// One tone per status, shared by every screen that shows it (Kan Product Admin design system, Badge).
// warning = waiting or partly done, info = new or in progress, success = done, danger = cancelled, failed or
// overdue. The brand orange is never a status (vault/standards/references/color-roles.md).

export const SALE_ORDER_STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  approved: 'info',
  partial: 'warning',
  paid: 'success',
  completed: 'success',
  cancelled: 'danger',
  rejected: 'danger',
  partially_returned: 'warning',
  returned: 'neutral',
};

export const PURCHASE_ORDER_STATUS_TONE: Record<string, BadgeTone> = {
  draft: 'neutral',
  pending: 'warning',
  active: 'info',
  partial: 'warning',
  completed: 'success',
  inactive: 'neutral',
};

export const PAYMENT_RECEIPT_STATUS_TONE: Record<string, BadgeTone> = {
  pending: 'warning',
  paid: 'success',
  cancelled: 'danger',
};

export const INVOICE_SUPPLIER_STATUS_TONE: Record<InvoiceSupplierStatus, BadgeTone> = {
  pending: 'warning',
  partial: 'warning',
  paid: 'success',
  cancelled: 'danger',
};

export const CONTACT_REQUEST_STATUS_TONE: Record<ContactRequestStatus, BadgeTone> = {
  new: 'info',
  contacting: 'warning',
  closed: 'neutral',
};

export const DATA_REQUEST_STATUS_TONE: Record<Exclude<DataRequestStatus, 'closed'>, BadgeTone> = {
  new: 'info',
  waiting_customer: 'neutral',
  verified: 'warning',
};

export const DATA_REQUEST_OUTCOME_TONE: Record<DataRequestOutcome, BadgeTone> = {
  account_deleted: 'success',
  copy_given: 'success',
  order_data_retained: 'success',
  rejected: 'danger',
};

export const STORE_ORDER_STATUS_TONE: Record<StoreOrderListStatus, BadgeTone> = {
  awaiting_payment: 'warning',
  paid: 'success',
  expired: 'neutral',
  awaiting_review: 'warning',
  cancelled: 'danger',
};

export const STORE_CANCELLATION_STATUS_TONE: Record<StoreCancellationStatus, BadgeTone> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'neutral',
};

export const STORE_PARCEL_STATUS_TONE: Record<StoreParcel['status'], BadgeTone> = {
  preparing: 'info',
  held: 'warning',
  shipped: 'success',
  voided: 'neutral',
  returned: 'danger',
};

export const STORE_PICKUP_STATUS_TONE: Record<StorePickupStatus, BadgeTone> = {
  awaiting_ready: 'neutral',
  ready: 'info',
  rescheduled: 'info',
  overdue: 'danger',
  pending_review: 'warning',
  picked_up: 'success',
};
