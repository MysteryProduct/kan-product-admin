import axios, { type InternalAxiosRequestConfig } from 'axios';
import { getApiErrorMessage, isLoginRequest } from './api-error';
import { reportApiFailure } from './error-reporter';
import {
  activity,
  isSomeoneElses,
  OTHER_EMPLOYEE_EVENT,
  PERMISSIONS_REFRESH_EVENT,
  session,
  SESSION_EXPIRED_EVENT,
  untilSignedIn,
} from './auth-storage';

declare module 'axios' {
  interface InternalAxiosRequestConfig {
    /** Which session of this page sent it. */
    sessionVersion?: number;
  }
}

/** Longer than this after the last touch, a request is the page refreshing itself. */
const UNATTENDED_MS = 60_000;

const isStatusCheck = (url = '') => /(?:^|\/)auth\/status(?:[?#]|$)/.test(url);
/** The two that are right whoever is signed in. */
const isSignInOrOut = (url = '') => isLoginRequest(url) || /(?:^|\/)auth\/logout$/.test(url);
/** Someone is waiting for its answer. */
const isAsked = (config?: InternalAxiosRequestConfig) =>
  !!config && !config.headers['X-Background'] && !isStatusCheck(config.url);

const axiosInstance = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3003/',
  timeout: 10000,
  headers: { 'Content-Type': 'application/json' },
  // The session is the API's own cookie.
  withCredentials: true,
});

axiosInstance.interceptors.request.use((config) => {
  // What one employee started must never be done as another.
  if (typeof window !== 'undefined' && !isSignInOrOut(config.url) && isSomeoneElses()) {
    // A change under way decides itself, when its answer comes, whose session stays. A sign-in under
    // way may be showing the recovery codes, once and only here; it leaves by itself when it is done.
    if (!session.leaving && !session.changing && !session.signingIn)
      window.dispatchEvent(new Event(OTHER_EMPLOYEE_EVENT));
    throw new axios.CanceledError();
  }
  config.sessionVersion = session.version;
  const now = Date.now();
  // The API does not count these as use, so a screen left alone still runs out.
  if (now - activity.lastInput > UNATTENDED_MS) {
    // Under the sign-in there is nothing to refresh, and every try would be refused. Only the status
    // check goes out: it is how the page learns of a sign-in in another tab.
    if (session.expired && !isStatusCheck(config.url)) throw new axios.CanceledError();
    config.headers['X-Background'] = '1';
  } else activity.lastSent = now;
  return config;
});

axiosInstance.interceptors.response.use(
  (response) => response,
  async (error: unknown) => {
    if (axios.isAxiosError(error)) {
      // No answer or a 5xx goes to the server log (TASK-0400 R5), with the
      // library's own wording rather than the text shown to the employee.
      reportApiFailure(error);
      error.message = getApiErrorMessage(error);
      if (typeof window !== 'undefined' && !isLoginRequest(error.config?.url)) {
        // A late response from an older session must not end a new one.
        const isCurrentSession = error.config?.sessionVersion === session.version;
        if (error.response?.status === 401 && isCurrentSession && !session.changing) {
          window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
          // The API refused it before doing anything, so what the employee asked for goes again
          // once they are back, and the page never hears of the refusal.
          if (session.expired && isAsked(error.config) && (await untilSignedIn()))
            return axiosInstance.request(error.config!);
        } else if (
          error.response?.status === 403 &&
          isCurrentSession &&
          !isStatusCheck(error.config?.url)
        ) {
          window.dispatchEvent(new Event(PERMISSIONS_REFRESH_EVENT));
        }
      }
    }
    // Preserve AxiosError.response, status, code and validation details.
    throw error;
  },
);

export default axiosInstance;
