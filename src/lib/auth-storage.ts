import Cookies from 'js-cookie';
import type { UserType } from '@/types/user';
import type { AuthStatus } from '@/types/auth';

export const SESSION_EXPIRED_EVENT = 'auth:session-expired';
/** Someone else is signed in now: this page has to go. */
export const OTHER_EMPLOYEE_EVENT = 'auth:other-employee';
export const PERMISSIONS_REFRESH_EVENT = 'auth:refresh-permissions';
/** The same employee signed in again over an open page: what failed quietly meanwhile can be read again. */
export const SESSION_RESUMED_EVENT = 'auth:session-resumed';

/**
 * The session itself is an HttpOnly cookie this code cannot read (TASK-0467). `version` counts the
 * sessions this page has seen, so an answer to an older one is told apart; `changing` is true while a
 * change that kills this session waits for its new cookie: a 401 in that gap is not a sign-out.
 * `signingIn` is true between a right password and the end of the sign-in. `expired` is true while the
 * sign-in covers the page. `owner` is the only employee this page ever works for, from its first
 * sign-in until it is loaded again, signed out or not: a loop or a queue they started may still be
 * running. `leaving` is true from the moment someone else signs in, until the browser loads anew.
 */
export const session = {
  version: 0,
  changing: false,
  signingIn: false,
  expired: false,
  owner: null as string | null,
  leaving: false,
};

const held: ((signedIn: boolean) => void)[] = [];

/** For a request refused because the session ran out: answers once the sign-in that covers the page is over. */
export const untilSignedIn = () => new Promise<boolean>((resolve) => held.push(resolve));

/** Ends the wait of every held request; `signedIn` says whether to send it again. */
export function endExpiry(signedIn: boolean): void {
  const resumed = session.expired && signedIn;
  session.expired = false;
  for (const resolve of held.splice(0)) resolve(signedIn);
  if (resumed) window.dispatchEvent(new Event(SESSION_RESUMED_EVENT));
}

/** When someone last touched this page: a request long after it is the page refreshing itself. */
export const activity = { lastInput: Date.now(), lastSent: Date.now() };

export function publicEmployee(value: unknown): UserType | null {
  if (!value || typeof value !== 'object') return null;
  const employee = value as Record<string, unknown>;
  if (
    typeof employee.employee_id !== 'string' ||
    !employee.employee_id ||
    typeof employee.employee_username !== 'string' ||
    !employee.employee_username
  )
    return null;
  return {
    employee_id: employee.employee_id,
    employee_username: employee.employee_username,
    ...(typeof employee.employee_firstname === 'string'
      ? { employee_firstname: employee.employee_firstname }
      : {}),
    ...(typeof employee.employee_lastname === 'string'
      ? { employee_lastname: employee.employee_lastname }
      : {}),
    ...(typeof employee.license_id === 'string'
      ? { license_id: employee.license_id }
      : {}),
  };
}

export function readCachedEmployee(): UserType | null {
  try {
    const value = Cookies.get('user');
    return value ? publicEmployee(JSON.parse(value)) : null;
  } catch {
    return null;
  }
}

/** The cookie all tabs share would sign this page's requests as somebody else. */
export function isSomeoneElses(): boolean {
  if (session.leaving) return true;
  const current = readCachedEmployee();
  return !!session.owner && !!current && current.employee_id !== session.owner;
}

export function employeeFromStatus(
  status: AuthStatus,
  cached: UserType | null,
): UserType | null {
  const principal = status.user;
  if (
    status.status !== 'ok' ||
    principal?.login_type !== 'employee' ||
    !principal.sub ||
    !principal.username
  )
    return null;
  return publicEmployee({
    ...(cached?.employee_id === principal.sub ? cached : {}),
    employee_id: principal.sub,
    employee_username: principal.username,
    license_id: principal.license_id,
  });
}

export function storeEmployee(user: UserType): void {
  Cookies.set('user', JSON.stringify(publicEmployee(user)), {
    expires: 7,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
  });
  // Permissions now live in AuthContext and are refreshed from the API.
  if (typeof window !== 'undefined') localStorage.removeItem('permissions');
}

export function clearStoredSession(): void {
  Cookies.remove('user');
  // Left by an Admin from before the session moved to its own cookie.
  Cookies.remove('token');
  if (typeof window !== 'undefined') localStorage.removeItem('permissions');
}
