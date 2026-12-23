import { readCachedEmployee } from './auth-storage';
import { scrub } from './log-scrub';

/**
 * TASK-0400 R5: browser errors of Admin reach the server log through the
 * API (`POST /client-errors`, employee session, rate limited per employee),
 * which writes them as `service: admin` lines. Script errors, unhandled
 * promise rejections and failed API calls (no answer, or 5xx) are sent; at
 * most MAX_REPORTS per page load and each kind of error once. Messages are
 * scrubbed here before they leave the browser and again by the API. Sending
 * never throws and never shows anything to the employee.
 */
export const MAX_REPORTS = 5;
export const REPORT_PATH = 'client-errors';

export type ReportKind = 'error' | 'unhandledrejection' | 'api';
export interface ClientReport {
  kind: ReportKind;
  name: string;
  message: string;
  stack?: string;
  status?: number;
  requestId?: string;
}

const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const VERSION = /^[\w.+-]{1,40}$/;

let sent = 0;
const seen = new Set<string>();

/** `/admin/sale-orders/123/edit` → `/admin/sale-orders/:id/edit`. */
export function pageRoute(pathname: string): string {
  const route = pathname
    .split('/')
    .map((segment) =>
      segment === '' || (/^[A-Za-z_.-]+$/.test(segment) && segment.length <= 60)
        ? segment
        : ':id',
    )
    .join('/');
  return route.startsWith('/') ? route.slice(0, 200) : '/';
}

function apiBase(): string {
  const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3003/';
  return base.endsWith('/') ? base : `${base}/`;
}

/** Sends one report; false when it was not sent (cap, repeat, no session). */
export function reportClientError(report: ClientReport): boolean {
  if (typeof window === 'undefined' || sent >= MAX_REPORTS) return false;
  // Without a session the API would refuse it; the login page reports nothing.
  if (!readCachedEmployee()) return false;
  const key = `${report.kind}|${report.name}|${report.status ?? ''}|${report.message}`;
  if (seen.has(key)) return false;
  seen.add(key);
  sent += 1;
  const version = process.env.NEXT_PUBLIC_APP_VERSION;
  const body = {
    kind: report.kind,
    route: pageRoute(window.location.pathname),
    name: report.name.replace(/[^\w$. -]/g, '').slice(0, 80) || 'Error',
    message: scrub(report.message).slice(0, 1000),
    stack: report.stack ? scrub(report.stack).slice(0, 4000) : undefined,
    status: report.status,
    requestId:
      report.requestId && REQUEST_ID.test(report.requestId)
        ? report.requestId
        : undefined,
    version: version && VERSION.test(version) ? version : undefined,
  };
  try {
    void fetch(apiBase() + REPORT_PATH, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        // Nobody asked for this request, so it does not count as using Admin.
        'X-Background': '1',
      },
      credentials: 'include',
      body: JSON.stringify(body),
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // Reporting must never become an error of its own.
  }
  return true;
}

function fromValue(kind: ReportKind, value: unknown): ClientReport {
  // By shape, not instanceof: an error from another frame is still an error.
  const e = value as { name?: unknown; message?: unknown; stack?: unknown };
  if (typeof e === 'object' && e !== null && typeof e.message === 'string') {
    return {
      kind,
      name: typeof e.name === 'string' ? e.name : 'Error',
      message: e.message,
      stack: typeof e.stack === 'string' ? e.stack : undefined,
    };
  }
  return {
    kind,
    name: 'Error',
    message: typeof value === 'string' ? value : 'non-error value',
  };
}

/**
 * Called by the axios response interceptor with the rejected error: reports
 * a call that got no answer, or a 5xx answer, with the API's request id.
 * Cancelled calls and the reporter's own calls are not reported.
 */
export function reportApiFailure(error: {
  name?: string;
  message: string;
  code?: string;
  config?: { url?: string };
  response?: { status: number; headers?: Record<string, unknown> };
}): boolean {
  if (error.code === 'ERR_CANCELED') return false;
  if (error.config?.url?.includes(REPORT_PATH)) return false;
  const status = error.response?.status;
  if (status !== undefined && status < 500) return false;
  const id = error.response?.headers?.['x-request-id'];
  return reportClientError({
    kind: 'api',
    name: error.name || 'AxiosError',
    message: error.message,
    status,
    requestId: typeof id === 'string' ? id : undefined,
  });
}

let installed = false;

/** Window listeners for script errors and unhandled rejections; once. */
export function installErrorReporter(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (event: ErrorEvent) => {
    // A failed image or script load has no error object; a cross-origin
    // script says only "Script error." Neither tells us anything.
    if (!event.error && !event.message) return;
    if (event.message === 'Script error.') return;
    reportClientError(fromValue('error', event.error ?? event.message));
  });
  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      // Failed API calls are reported once, by the axios interceptor.
      const reason = event.reason as { isAxiosError?: boolean } | undefined;
      if (reason?.isAxiosError) return;
      reportClientError(fromValue('unhandledrejection', event.reason));
    },
  );
}
