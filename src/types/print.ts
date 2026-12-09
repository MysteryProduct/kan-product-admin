// TASK-0410: what the SO, PO and goods-receipt detail responses add for their A4 sheets.

/** The shop letterhead: the first settings row, trimmed; an empty value is null. */
export interface PrintShop {
  name: string | null;
  address: string | null;
  tax_id: string | null;
  branch_code: string | null;
  phone: string | null;
}

/** The newest `approved` history entry; `by` is null when the employee no longer exists. */
export interface PrintApproval {
  at: string;
  by: string | null;
}
