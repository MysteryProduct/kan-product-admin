import type { ReactNode } from 'react';
import type { PendingWork } from '@/types/dashboard';

export interface AdminMenuLeaf {
  title: string;
  menu_name: string;
  href: string;
  /** Dashboard pending-work counts that add up to the number shown beside this page. */
  pending?: (keyof PendingWork)[];
}

export interface AdminMenuItem {
  title: string;
  icon: ReactNode;
  href?: string;
  /** A single link shown when the employee can view at least one of these menus. */
  anyMenu?: string[];
  subItems?: AdminMenuLeaf[];
}

export interface AdminMenuSection {
  heading: string;
  items: AdminMenuItem[];
}

const icon = (d: string) => (
  <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);

export const adminMenu: AdminMenuSection[] = [
  {
    heading: 'HOME',
    items: [
      {
        title: 'Dashboard',
        icon: icon('M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z'),
        href: '/',
      },
      {
        title: 'Dashboard ยอดขาย',
        icon: icon('M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z'),
        href: '/admin/sales-dashboard',
      },
      {
        title: 'คู่มือการใช้งาน',
        icon: icon('M12 6.5C10.5 5.3 8.4 4.8 4 5v13c4.4-.2 6.5.3 8 1.5 1.5-1.2 3.6-1.7 8-1.5V5c-4.4-.2-6.5.3-8 1.5Zm0 0v13'),
        href: '/admin/manual',
      },
    ],
  },
  {
    heading: 'APPS',
    items: [
      {
        title: 'สินค้า',
        icon: icon('M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4'),
        subItems: [
          { title: 'สินค้า', menu_name: 'products', href: '/admin/products' },
          { title: 'แบบสินค้า Custom', menu_name: 'products', href: '/admin/custom-templates' },
          { title: 'ผลิตสินค้า', menu_name: 'job_orders', href: '/admin/job-orders' },
          // TASK-0210 D2: the review shares the job_orders menu (no new permission).
          { title: 'ตรวจไฟล์ Custom', menu_name: 'job_orders', href: '/admin/custom-review' },
        ],
      },
      {
        title: 'สต็อก',
        icon: icon('M4 7l8-4 8 4-8 4-8-4zm0 5l8 4 8-4M4 17l8 4 8-4'),
        href: '/admin/stock',
        anyMenu: ['stock_material', 'stock_product', 'store_fulfillment'],
      },
      {
        title: 'จัดซื้อ',
        icon: icon('M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4'),
        subItems: [
          { title: 'ใบสั่งซื้อ', menu_name: 'purchase_orders', href: '/admin/purchase-orders', pending: ['purchase_orders_to_approve'] },
          { title: 'ใบรับสินค้า', menu_name: 'purchase_receipt', href: '/admin/purchase-receipt' },
          { title: 'ใบจ่ายชำระหนี้', menu_name: 'invoice_supplier', href: '/admin/invoice-supplier' },
        ],
      },
      {
        title: 'ขายสินค้า',
        icon: icon('M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z'),
        subItems: [
          { title: 'ใบสั่งขาย', menu_name: 'sale_orders', href: '/admin/sale-orders', pending: ['sale_orders_to_approve'] },
          { title: 'ใบเสร็จรับเงิน', menu_name: 'payment_receipts', href: '/admin/payment-receipts' },
          { title: 'งาน Custom หลังผลิต', menu_name: 'sale_orders', href: '/admin/custom-post-production' },
        ],
      },
      {
        title: 'หน้าร้านออนไลน์',
        icon: icon('M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-4l-3 3-3-3z'),
        subItems: [
          { title: 'คำขอติดต่อกลับ', menu_name: 'contact_requests', href: '/admin/contact-requests', pending: ['contact_requests_new'] },
          { title: 'จัดส่งพัสดุ', menu_name: 'store_fulfillment', href: '/admin/store-fulfillment',
            pending: ['store_orders_to_review', 'store_cancellations_to_decide', 'store_orders_to_ship', 'store_orders_to_pickup', 'store_refunds_unfinished'] },
          { title: 'คำขอข้อมูลส่วนบุคคล', menu_name: 'data_requests', href: '/admin/data-requests' },
        ],
      },
      {
        title: 'จัดการข้อมูลพื้นฐาน',
        icon: icon('M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4'),
        subItems: [
          { title: 'วัตถุดิบ', menu_name: 'materials', href: '/admin/materials' },
          { title: 'สีของสินค้า', menu_name: 'colors', href: '/admin/colors' },
          { title: 'ขนาดของสินค้า', menu_name: 'sizes', href: '/admin/sizes' },
          { title: 'ประเภทสินค้า', menu_name: 'categories', href: '/admin/categories' },
          { title: 'หน่วยสินค้า', menu_name: 'product_unit', href: '/admin/product-unit' },
          { title: 'ผู้จัดจำหน่าย', menu_name: 'suppliers', href: '/admin/suppliers' },
          { title: 'บัญชีรับเงิน', menu_name: 'bank_accounts', href: '/admin/bank-account' },
          { title: 'ตั้งค่าพื้นฐาน', menu_name: 'settings', href: '/admin/settings' },
          { title: 'พนักงาน', menu_name: 'employees', href: '/admin/employees' },
          { title: 'สิทธิ์ผู้ใช้งาน', menu_name: 'employee_licenses', href: '/admin/license' },
          { title: 'ประวัติสิทธิ์และพนักงาน', menu_name: 'access_logs', href: '/admin/access-logs' },
        ],
      },
    ],
  },
];

/** "/" redirects to the dashboard at "/admin", so both count as Dashboard. */
export function isMenuHrefActive(href: string, pathname: string): boolean {
  return pathname === href || (href === '/' && pathname === '/admin') || (href !== '/' && pathname.startsWith(`${href}/`));
}

/** The menu path to the current page, for the header breadcrumb: [group, page] or [page]. */
export function getMenuTrail(pathname: string): string[] {
  for (const section of adminMenu) {
    for (const item of section.items) {
      if (item.href && isMenuHrefActive(item.href, pathname)) return [item.title];
      const leaf = item.subItems?.find((sub) => pathname === sub.href || pathname.startsWith(`${sub.href}/`));
      if (leaf) return [item.title, leaf.title];
    }
  }
  return [];
}

/** Work waiting on this page: undefined when the API sent none of its counts (no permission, or not loaded). */
export function pendingCount(leaf: AdminMenuLeaf, work: PendingWork | undefined): number | undefined {
  if (!work || !leaf.pending) return undefined;
  const known = leaf.pending.filter((key) => work[key] !== undefined);
  if (known.length === 0) return undefined;
  return known.reduce((sum, key) => sum + (work[key] ?? 0), 0);
}
