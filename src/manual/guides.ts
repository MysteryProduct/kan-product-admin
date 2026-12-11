/**
 * The Admin pages that have help. This small list loads with every page; the articles do not
 * (see `useManual`). Add a page here when it gets its first article.
 */
export interface GuidePage {
  key: string;
  title: string;
  path: string;
  /** The menu permission that shows this page's articles. */
  menu: string;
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
    articleRoutes: { '/admin/sale-orders/new': 'sale-order-create' },
  },
  {
    key: 'payment-receipts',
    title: 'ใบเสร็จรับเงิน',
    path: '/admin/payment-receipts',
    menu: 'payment_receipts',
    articleRoutes: { '/admin/payment-receipts/new': 'receive-payment' },
  },
];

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
