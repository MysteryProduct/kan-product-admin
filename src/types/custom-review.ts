// TASK-0210: the shop's review of the files a customer sent through LINE OA.
// Shapes follow kan-product-api `custom-review.service.ts` (list, detail).

export const REVIEW_STATUSES = [
  'awaiting_line_files',
  'reviewing',
  'needs_changes',
  'approved_for_production',
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export type ReviewOutcome = 'received' | 'needs_changes' | 'approved';

export interface ReviewQueueRow {
  id: string;
  code: string;
  saleOrderId: string;
  saleOrderCode: string;
  /** `in_production` only when searching (TASK-0459): its finish date can still be moved. */
  status: ReviewStatus | 'in_production';
  revision: number;
  buyerName: string;
  itemCount: number;
  total: number;
  updatedAt: string;
  lastReview: { outcome: ReviewOutcome; at: string } | null;
}

export interface ReviewQueueResponse {
  data: ReviewQueueRow[];
  meta: {
    total: number;
    page: number;
    limit: number;
    last_page: number;
    counts: Record<ReviewStatus, number> & { in_production?: number };
  };
}

/** A layer as the Store stored it: metadata only, never image bytes. */
export type DesignLayer =
  | { layer_id?: string; kind: 'image'; file_name?: string; width?: number; height?: number }
  | { layer_id?: string; kind: 'text'; text?: string }
  | { layer_id?: string; kind?: string };

export interface ReviewItem {
  itemNo: number;
  templateCode: string;
  templateRevision: number;
  templateName: string;
  saleUnit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  options: { group: string; value: string }[];
  imageLayers: number;
  textLayers: number;
  design: { selections?: Record<string, string>; layers?: DesignLayer[] };
}

export interface ReviewHistoryEntry {
  outcome: ReviewOutcome;
  revision: number;
  reason: string | null;
  reviewedAt: string;
  reviewer: string | null;
}

export interface ReviewDetail {
  requestId: string;
  code: string;
  saleOrderCode: string;
  /** `cancelled` when the sale order was cancelled; otherwise the request's own status (custom_request CHECK). */
  status:
    | ReviewStatus
    | 'cancelled'
    | 'awaiting_deposit'
    | 'in_production'
    | 'produced'
    | 'awaiting_balance'
    | 'ready_to_ship'
    | 'shipped';
  revision: number;
  subtotal: number;
  shippingFee: number;
  vatRate: number;
  total: number;
  depositRequired: number;
  /** True once the deposit is covered (API boolean, not an amount; TASK-0394 I1). */
  depositPaid: boolean;
  outstanding: number;
  buyer: { name: string; phone: string };
  recipient: {
    name: string;
    phone: string;
    addressLine1: string;
    addressLine2: string | null;
    district: string;
    province: string;
    postalCode: string;
  };
  note: string | null;
  items: ReviewItem[];
  saleOrderId: string;
  approvedRevision: number | null;
  hasJobOrder: boolean;
  /** TASK-0211: the Job Order made from this request, if any. */
  jobOrder: { id: string; code: string | null; status: 'pending' | 'in_progress' | 'completed' | 'cancelled' | string | null } | null;
  /** Deposit rows cover what the revision asked (TASK-0218). */
  depositCovered: boolean;
  reviews: ReviewHistoryEntry[];
  /** TASK-0459: the finish date told to the customer, first and latest (YYYY-MM-DD); null before any. */
  finishDate: { promised: string; current: string } | null;
  /** Every date told, the first one first. */
  finishDates: { date: string; setAt: string; setBy: string | null }[];
}

/** TASK-0390: one material line of a request, named for the dialog. */
export interface RecipeMaterialLine {
  material_id: string;
  material_name: string;
  product_unit_id: number;
  unit_name: string;
  quantity: number;
}

/** TASK-0390: what "ดึงสูตรล่าสุด" would change; nothing is written by reading it. */
export interface RecipeRefreshPreview {
  custom_request_code: string;
  revision: number;
  template_code: string;
  /** The template revision on sale that the new list comes from. */
  template_revision: number;
  /** An unpublished draft, which the refresh never uses (owner Q6). */
  draft_revision: number | null;
  changed: boolean;
  current: RecipeMaterialLine[];
  next: RecipeMaterialLine[];
}
