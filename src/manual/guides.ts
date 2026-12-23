import { STOCK_MENUS } from '@/lib/permission-routes';

/**
 * The Admin pages that have help. This small list loads with every page; the articles do not
 * (see `useManual`). Add a page here when it gets its first article.
 */
export interface GuidePage {
  key: string;
  title: string;
  path: string;
  /** The menu permission that shows this page's articles; of a list, any one is enough. */
  menu: string | string[];
  /** Routes under `path` that open on one article; `*` stands for one path segment. */
  articleRoutes?: Record<string, string>;
}

export const OVERVIEW_PAGE = 'overview';
export const MANUAL_PATH = '/admin/manual';

export const GUIDE_PAGES: GuidePage[] = [
  {
    key: 'sale-orders',
    title: 'ใบสั่งขาย',
    path: '/admin/sale-orders',
    menu: 'sale_orders',
    articleRoutes: { '/admin/sale-orders/new': 'sale-order-create', '/admin/sale-orders/*/edit': 'sale-order-edit' },
  },
  {
    key: 'payment-receipts',
    title: 'ใบเสร็จรับเงิน',
    path: '/admin/payment-receipts',
    menu: 'payment_receipts',
    articleRoutes: { '/admin/payment-receipts/new': 'receive-payment', '/admin/payment-receipts/*/edit': 'receipt-edit' },
  },
  {
    key: 'job-orders',
    title: 'ผลิตสินค้า',
    path: '/admin/job-orders',
    menu: 'job_orders',
  },
  {
    key: 'stock',
    title: 'สต็อก',
    path: '/admin/stock',
    menu: STOCK_MENUS,
  },
  {
    key: 'store-fulfillment',
    title: 'จัดส่งพัสดุ',
    path: '/admin/store-fulfillment',
    menu: 'store_fulfillment',
  },
  {
    key: 'data-requests',
    title: 'คำขอข้อมูลส่วนบุคคล',
    path: '/admin/data-requests',
    menu: 'data_requests',
  },
  {
    key: 'custom-review',
    title: 'ตรวจไฟล์ Custom',
    path: '/admin/custom-review',
    menu: 'job_orders',
  },
  {
    key: 'custom-post-production',
    title: 'งาน Custom หลังผลิต',
    path: '/admin/custom-post-production',
    menu: 'sale_orders',
  },
  {
    key: 'products',
    title: 'สินค้า',
    path: '/admin/products',
    menu: 'products',
    articleRoutes: { '/admin/products/new': 'product-create' },
  },
  {
    key: 'materials',
    title: 'วัตถุดิบ',
    path: '/admin/materials',
    menu: 'materials',
  },
  {
    key: 'colors',
    title: 'สีของสินค้า',
    path: '/admin/colors',
    menu: 'colors',
  },
  {
    key: 'sizes',
    title: 'ขนาดของสินค้า',
    path: '/admin/sizes',
    menu: 'sizes',
  },
  {
    key: 'categories',
    title: 'ประเภทสินค้า',
    path: '/admin/categories',
    menu: 'categories',
  },
  {
    key: 'product-unit',
    title: 'หน่วยสินค้า',
    path: '/admin/product-unit',
    menu: 'product_unit',
  },
  {
    key: 'bank-account',
    title: 'บัญชีรับเงิน',
    path: '/admin/bank-account',
    menu: 'bank_accounts',
  },
];

export const guideMenus = (page: GuidePage): string[] => (Array.isArray(page.menu) ? page.menu : [page.menu]);

export const guidePage = (key: string): GuidePage | undefined => GUIDE_PAGES.find((page) => page.key === key);

export interface Guide {
  page: GuidePage;
  /** The article this route opens on; null opens the list. */
  articleId: string | null;
}

const matches = (pattern: string, pathname: string) => {
  const want = pattern.split('/');
  const have = pathname.split('/');
  return want.length === have.length && want.every((part, index) => part === '*' || part === have[index]);
};

/** The help for an Admin path, or null when the page has none. */
export function guideFor(pathname: string): Guide | null {
  const page = GUIDE_PAGES.find(({ path }) => pathname === path || pathname.startsWith(`${path}/`));
  if (!page) return null;
  const route = Object.keys(page.articleRoutes ?? {}).find((pattern) => matches(pattern, pathname));
  return { page, articleId: route ? page.articleRoutes![route] : null };
}
