import { NextResponse, type NextRequest } from 'next/server';
import { pagePolicy } from './lib/csp';

/** Every page gets its policy here (TASK-0469); only files that are never pages are left out. */
export function proxy(request: NextRequest) {
  const { forward, protect } = pagePolicy(request);
  return protect(NextResponse.next({ request: { headers: forward } }));
}

export const config = {
  matcher: '/((?!_next/static/|_next/image|manual/).*)',
};
