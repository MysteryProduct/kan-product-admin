import { PaginationMeta } from './pagination';
import { VatType } from '@/lib/vat';
import type { PrintApproval, PrintShop } from './print';

export interface PurchaseReceiptListItem {
  purchase_receipt_list_id?: string;
  material_id: string;
  purchase_order_list_id: string;
  purchase_receipt_list_qty: number;
  purchase_receipt_list_price: number;
  purchase_receipt_list_total: number;
  purchase_receipt_id?: string;
  create_at?: Date;
  product_unit_id: number;
  material?: {
    material_id: string;
    material_name: string;
    material_price?: number;
  };
  productUnit?: {
    product_unit_id: number;
    product_unit_name: string;
  };
  purchaseOrderList?: {
    purchase_order_list_id: string;
    material_id?: string;
    material?: {
      material_id: string;
      material_name: string;
      material_price?: number;
    };
    purchase_order_list_qty?: number;
    purchase_order_list_price?: number;
    purchase_order_list_total?: number;
    purchase_order_list_balance_qty?: number;
  };
}

export interface PurchaseReceipt {
  purchase_receipt_id: string;
  purchase_receipt_code?: string;
  // The code before the TASK-0112 renumbering, if it had another ("เลขเดิม").
  legacy_code?: string | null;
  purchase_order_id: string;
  supplier_id: string;
  entry_date: Date;
  purchase_receipt_detail?: string;
  vat_type?: VatType;
  purchase_receipt_subtotal?: number;
  purchase_receipt_vat_amount?: number;
  purchase_receipt_total: number;
  create_at?: Date;
  create_by?: string;
  update_at?: Date;
  update_by?: string;
  purchase_receipt_status: 'pending' | 'approved' | 'rejected';
  supplier?: {
    supplier_id: string;
    supplier_name: string;
    // TASK-0410: printed on the A4 sheet; the API returns the whole supplier row.
    supplier_address?: string | null;
    tax_id?: string | null;
    supplier_phone?: string | null;
    supplier_contact?: string | null;
  };
  purchaseOrder?: {
    purchase_order_id: string;
    purchase_order_code?: string;
    purchase_order_name?: string;
  };
  purchaseReceiptLists?: PurchaseReceiptListItem[];
  // TASK-0410: detail response only.
  shop?: PrintShop;
  approval?: PrintApproval | null;
  /** The supplier invoices that refer to this receipt; one that has any cannot be cancelled. */
  invoice_codes?: string[];
}

export interface PurchaseReceiptResponse {
  data: PurchaseReceipt[];
  meta: PaginationMeta;
}

export interface CreatePurchaseReceiptDto {
  purchase_order_id: string;
  supplier_id: string;
  entry_date: string;
  purchase_receipt_detail?: string;
  vat_type?: VatType;
  purchase_receipt_subtotal?: number;
  purchase_receipt_vat_amount?: number;
  purchase_receipt_total: number;
  create_by?: string;
  purchaseReceiptLists: {
    material_id: string;
    purchase_order_list_id: string;
    purchase_receipt_list_qty: number;
    purchase_receipt_list_price: number;
    purchase_receipt_list_total: number;
    product_unit_id: number;
    create_at?: string;
  }[];
}

export interface UpdatePurchaseReceiptDto extends CreatePurchaseReceiptDto {
  purchase_receipt_id: string;
  update_by?: string;
}
