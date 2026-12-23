import type { NextRequest, NextResponse } from 'next/server';

const API = new URL(
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3003/',
).origin;

/**
 * What a page may load and run (TASK-0469). `strict-dynamic` lets a script that
 * carries the nonce add others, which is how Next loads its chunks. Styles stay
 * inline: React writes `style=` attributes, which no nonce covers.
 */
function policy(nonce: string, development: boolean): string {
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'` +
      (development ? ` 'unsafe-eval'` : ''),
    `style-src 'self' 'unsafe-inline'`,
    `img-src 'self' blob: data: ${API}`,
    // Product videos, before and after they are saved.
    `media-src 'self' blob: ${API}`,
    // blob: is for three.js, which reads a model's own textures that way.
    `connect-src 'self' blob: ${API}` + (development ? ' ws:' : ''),
    `frame-src 'none'`,
    `object-src 'none'`,
    `base-uri 'none'`,
    `form-action 'self'`,
    `frame-ancestors 'none'`,
  ].join('; ');
}

const ENFORCE = 'content-security-policy';
const REPORT = 'content-security-policy-report-only';

/**
 * Gives one request its policy: `forward` are the request headers for the page,
 * where Next reads the nonce it puts on its scripts, and `protect` sets the
 * header on the answer. CSP_MODE=report-only only reports, except that no other
 * site may frame the page in either mode. That takes X-Frame-Options then: Next
 * reads the nonce from the enforced header whenever an answer has one.
 */
export function pagePolicy(request: NextRequest) {
  const reportOnly = process.env.CSP_MODE === 'report-only';
  const value = policy(
    Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64'),
    process.env.NODE_ENV === 'development',
  );
  const forward = new Headers(request.headers);
  // Next would believe a nonce the visitor sent.
  forward.delete(REPORT);
  forward.set(ENFORCE, value);
  return {
    forward,
    protect(response: NextResponse) {
      if (reportOnly) {
        response.headers.set('x-frame-options', 'DENY');
        response.headers.set(REPORT, value);
      } else {
        response.headers.set(ENFORCE, value);
      }
      return response;
    },
  };
}
