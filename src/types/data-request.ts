import type { PaginationMeta } from './pagination';

export type DataRequestKind = 'deletion' | 'copy';
export type DataRequestStatus = 'new' | 'waiting_customer' | 'verified' | 'closed';
export type DataRequestOutcome = 'account_deleted' | 'order_data_retained' | 'copy_given' | 'rejected';
export type DataRequestSubject = 'member' | 'guest';

/** When a step happened and who did it; `by` is null when the customer did. */
export interface DataRequestStep {
  at: string;
  by: { employeeId: string; name: string | null } | null;
}

/** A request to delete an account or to have a copy of one's data (TASK-0451). */
export interface DataRequest {
  dataRequestId: string;
  kind: DataRequestKind;
  status: DataRequestStatus;
  /** A member's request. The email is null once the account is deleted. */
  member: { email: string | null; accountDeleted: boolean } | null;
  /** A Guest's request, which is about one order. */
  order: {
    saleOrderCode: string | null;
    customRequestCode: string | null;
    /** The phone the Guest ordered with; only on one open request, null once the order is not a Guest's. */
    phone?: string | null;
  } | null;
  receivedAt: string;
  /** When the link should be sent, or the Guest called back. */
  firstStepDueAt: string;
  dueAt: string;
  overdue: boolean;
  created: DataRequestStep;
  linkSent: DataRequestStep | null;
  linkResent: DataRequestStep | null;
  linkUsable: boolean;
  callback: DataRequestStep | null;
  dataShown: DataRequestStep | null;
  closed: (DataRequestStep & { outcome: DataRequestOutcome; reason: string | null }) | null;
}

/** One request; `blockedBy` is what still prevents an open deletion. */
export interface DataRequestDetail extends DataRequest {
  blockedBy: { code: string; count: number; message: string }[];
}

export interface DataRequestList {
  data: DataRequest[];
  meta: PaginationMeta;
}

export type DataRequestView = 'open' | 'overdue' | 'closed';

export interface DataRequestFilters {
  view: DataRequestView;
  status: Exclude<DataRequestStatus, 'closed'> | '';
  kind: DataRequestKind | '';
  subject: DataRequestSubject | '';
}

export interface CreateMemberDataRequestDto {
  kind: DataRequestKind;
  email: string;
  received_at?: string;
}

export interface CreateGuestDataRequestDto {
  kind: DataRequestKind;
  code: string;
  phone: string;
  received_at?: string;
}

export interface CloseDataRequestDto {
  outcome: 'completed' | 'rejected';
  reason?: string;
}

// What a Guest's order holds, as PersonalDataCopyService.issueGuestOrder() answers it.

interface CopyAddress {
  recipientName?: string | null;
  recipientPhone?: string | null;
  addressLine1?: string | null;
  addressLine2?: string | null;
  district?: string | null;
  province?: string | null;
  postalCode?: string | null;
}

interface CopyLine {
  productName: string;
  quantity: number;
}

interface CopyRefundAccount {
  bank: string;
  lastDigits: string | null;
}

export interface GuestCopyOrder extends CopyAddress {
  saleOrderCode: string;
  status: string;
  fulfillmentMethod: 'delivery' | 'pickup';
  createdAt: string;
  guestPhone: string | null;
  subtotal: number;
  shippingFee: number;
  total: number;
  items: (CopyLine & { unitPrice: number; lineTotal: number })[];
  payments: {
    paidFor: 'order' | 'shipping';
    method: string;
    amount: number;
    status: string;
    cardBrand: string | null;
    cardLastDigits: string | null;
    createdAt: string;
    paidAt: string | null;
  }[];
  shippingCharges: {
    reason: string;
    amount: number;
    status: string;
    issuedAt: string;
    paidAt: string | null;
    voidedAt: string | null;
  }[];
  pickup: {
    readyAt: string | null;
    dueAt: string | null;
    secondAppointmentAt: string | null;
    pickedUpAt: string | null;
    recipientName: string | null;
  } | null;
  deliveryConversion: { convertedAt: string; previousAddress: CopyAddress | null } | null;
  parcels: (CopyAddress & {
    carrierName: string;
    trackingNumber: string;
    status: string;
    shippedAt: string | null;
    returnedAt: string | null;
    items: CopyLine[];
    previousAddresses: (CopyAddress & { changedAt: string })[];
  })[];
  returns: { reason: string; createdAt: string; items: CopyLine[] }[];
}

export interface GuestCopyCustomRequest extends CopyAddress {
  requestCode: string;
  saleOrderCode: string | null;
  status: string;
  buyerName: string | null;
  buyerPhone: string | null;
  note: string | null;
  createdAt: string;
  revisions: {
    revision: number;
    subtotal: number;
    shippingFee: number;
    total: number;
    depositRequired: number;
    createdAt: string;
    items: {
      templateName: string;
      saleUnit: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
      options: { group: string; value: string }[];
      layers: { kind?: string; text?: string; fileName?: string }[];
    }[];
  }[];
  payments: { kind: string; amount: number; recordedAt: string }[];
}

export interface GuestDataCopy {
  issuedAt: string;
  orders: GuestCopyOrder[];
  customRequests: GuestCopyCustomRequest[];
  taxInvoiceRequests: {
    buyerName: string;
    buyerAddress: string;
    buyerTaxId: string;
    buyerBranchType: string;
    buyerBranchCode: string | null;
    createdAt: string;
  }[];
  cancellationRequests: {
    requestedBy: string;
    reason: string | null;
    status: string;
    decisionNote: string | null;
    createdAt: string;
    decidedAt: string | null;
    refundAccount: CopyRefundAccount | null;
  }[];
  refunds: {
    kind: string;
    channel: string;
    status: string;
    /** Asked for; `confirmedAmount` is what really went back, and may be less. */
    amount: number;
    confirmedAmount: number | null;
    createdAt: string;
    confirmedAt: string | null;
    refundAccount: CopyRefundAccount | null;
  }[];
}
