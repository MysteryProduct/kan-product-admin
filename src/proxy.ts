import { NextResponse, type NextRequest } from 'next/server';
import { pagePolicy } from './lib/csp';

/**
 * Every page gets its policy here (TASK-0469). An address under a folder of
 * files is a page too when no such file exists, so only Next's own two
 * endpoints are left out.
 */
export function proxy(request: NextRequest) {
  const { forward, protect } = pagePolicy(request);
  return protect(NextResponse.next({ request: { headers: forward } }));
}

export const config = {
  matcher: '/((?!_next/static/|_next/image$).*)',
};
