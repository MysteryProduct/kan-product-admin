import { PaginationMeta } from './pagination';
import { VatType } from '@/lib/vat';
import type { PrintApproval, PrintShop } from './print';
export interface PurchaseOrderItem {
  purchase_order_list_id: number;
  material_id: string;
  purchase_order_list_qty: number;
  purchase_order_list_price: number;
  purchase_order_list_total: number;
  purchase_order_id: string;
  product_unit_id?: number;
  material?: {
    material_id: string;
    material_name: string;
    material_price: number;
  };
  productUnit?: {
    product_unit_id: number;
    product_unit_name: string;
  };
}

export interface PurchaseOrder {
  purchase_order_id: string;
  purchase_order_name: string;
  purchase_order_detail: string;
  purchase_order_code: string;
  // The code before the TASK-0112 renumbering, if it had another ("เลขเดิม").
  legacy_code?: string | null;
  supplier?:{
    supplier_id:  string;
    supplier_name: string;
    // TASK-0410: printed on the A4 sheet; the API returns the whole supplier row.
    supplier_address?: string | null;
    tax_id?: string | null;
    supplier_phone?: string | null;
    supplier_contact?: string | null;
  };
  supplier_id: string;
  purchaseOrderLists?: PurchaseOrderItem[];
  vat_type?: VatType;
  /** The rate the order was saved with; 0 when it has no VAT. */
  vat_rate?: number | string | null;
  purchase_order_subtotal?: number;
  purchase_order_vat_amount?: number;
  purchase_order_total: number;
  purchase_date: Date;
  create_at?: Date;
  purchase_order_status: 'draft' | 'pending' | 'active' | 'inactive' | 'partial' | 'completed';
  // TASK-0410: detail response only.
  shop?: PrintShop;
  approval?: PrintApproval | null;
}

export interface PurchaseOrderResponse {
  data: PurchaseOrder[];
  meta: PaginationMeta;
}

export interface CreatePurchaseOrderDto {
  purchase_order_name: string;
  purchase_order_detail: string;
  supplier_id: string;
  vat_type?: VatType;
  purchase_order_subtotal?: number;
  purchase_order_vat_amount?: number;
  create_by?: string;
  purchase_order_total: number;
  /** Saves a draft that purchasing submits for approval later (TASK-0320). */
  save_as_draft?: boolean;
  purchaseOrderLists: {
    material_id: string;
    purchase_order_list_qty: number;
    purchase_order_list_price: number;
    purchase_order_list_total: number;
    product_unit_id?: number;
  }[];
}

export interface UpdatePurchaseOrderDto extends CreatePurchaseOrderDto {
  purchase_order_id: string;
  update_by: string;
}
