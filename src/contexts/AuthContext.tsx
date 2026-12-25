'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import { flushSync } from 'react-dom';
import axios from 'axios';
import AuthModel from '@/models/auth-model';
import type { AuthResponse, OwnerProof } from '@/types/auth';
import type { UserType } from '@/types/user';
import type { PermissionItem } from '@/types/permission';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  activity,
  clearStoredSession,
  employeeFromStatus,
  endExpiry,
  publicEmployee,
  readCachedEmployee,
  session,
  storeEmployee,
  OTHER_EMPLOYEE_EVENT,
  SESSION_EXPIRED_EVENT,
  PERMISSIONS_REFRESH_EVENT,
} from '@/lib/auth-storage';

interface AuthContextType {
  user: UserType | null;
  permissions: PermissionItem[];
  isLoading: boolean;
  sessionError: string | null;
  refreshSession: () => Promise<void>;
  openSession: (response: AuthResponse) => void;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
  confirmAuthenticatorChange: (code: string) => Promise<void>;
  removePasskey: (passkeyId: string, proof: OwnerProof) => Promise<void>;
  /** Ends the session at the API first; rejects, and stays signed in, when that fails. */
  logout: () => Promise<void>;
  /** For when the API has already ended it. */
  forgetSession: () => void;
  /** The session ran out while this page was open; `user` is still whose page it is. */
  isExpired: boolean;
  isAuthenticated: boolean;
}

/** Someone who types for long without a request still counts as using Admin. */
const HEARTBEAT_MS = 5 * 60_000;
const INPUT_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'];

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const authModel = new AuthModel();

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserType | null>(null);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const requestVersion = useRef(0);

  const [isExpired, setIsExpired] = useState(false);
  // Whose page this is, for callbacks that outlive a render.
  const owner = useRef<UserType | null>(null);

  const forgetSession = useCallback(() => {
    requestVersion.current += 1;
    session.version += 1;
    owner.current = null;
    clearStoredSession();
    setUser(null);
    setPermissions([]);
    setSessionError(null);
    setIsExpired(false);
    setIsLoading(false);
    endExpiry(false);
  }, []);

  /**
   * Someone else is signed in: nothing of the first employee may stay on screen or go on running,
   * and only loading the page anew ends the loops and queues they started.
   */
  const leaveToOther = useCallback(() => {
    requestVersion.current += 1;
    session.version += 1;
    // From here no request goes out, not even the next one of a loop that a refusal lets go on.
    session.leaving = true;
    // Taken down first, or an unfinished form could ask to stay.
    flushSync(() => {
      setUser(null);
      setPermissions([]);
      setIsExpired(false);
      // Signed out would send the page to the sign-in instead.
      setIsLoading(true);
    });
    endExpiry(false);
    window.location.assign('/');
  }, []);

  const logout = useCallback(async () => {
    await authModel.logout();
    forgetSession();
  }, [forgetSession]);

  const refreshSession = useCallback(async () => {
    if (session.leaving) return;
    const version = ++requestVersion.current;
    // Another tab may have dropped the name: on an open page only the API says the session is over.
    if (!readCachedEmployee() && !owner.current) {
      forgetSession();
      return;
    }
    try {
      const status = await authModel.getStatus();
      // The sign-in in progress says itself when it is done.
      if (version !== requestVersion.current || session.signingIn) return;
      const employee = employeeFromStatus(status, readCachedEmployee() ?? owner.current);
      if (!employee) {
        forgetSession();
        return;
      }
      storeEmployee(employee);
      if (session.owner && session.owner !== employee.employee_id) {
        leaveToOther();
        return;
      }
      session.owner = employee.employee_id;
      owner.current = employee;
      setUser(employee);
      setPermissions(Object.values(status.user.permissions ?? {}));
      setSessionError(null);
      setIsExpired(false);
      endExpiry(true);
    } catch (error) {
      if (version === requestVersion.current)
        setSessionError(getApiErrorMessage(error));
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, [forgetSession, leaveToOther]);

  useEffect(() => {
    // Background refresh does not toggle loading or unmount a form draft.
    void Promise.resolve().then(refreshSession);
    const refresh = () => {
      void refreshSession();
    };
    // The page stays mounted under the sign-in that covers it, with everything typed in it.
    const expire = () => {
      if (!owner.current) return forgetSession();
      requestVersion.current += 1;
      session.expired = true;
      setIsExpired(true);
      setIsLoading(false);
    };
    // The browser's Back may bring this page back as it was left: with nothing on it.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted && session.leaving) window.location.reload();
    };
    const touch = () => {
      activity.lastInput = Date.now();
      if (owner.current && activity.lastInput - activity.lastSent > HEARTBEAT_MS) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener(PERMISSIONS_REFRESH_EVENT, refresh);
    window.addEventListener(SESSION_EXPIRED_EVENT, expire);
    window.addEventListener(OTHER_EMPLOYEE_EVENT, leaveToOther);
    window.addEventListener('pageshow', restored);
    for (const type of INPUT_EVENTS) window.addEventListener(type, touch, { capture: true, passive: true });
    return () => {
      requestVersion.current += 1;
      window.removeEventListener('focus', refresh);
      window.removeEventListener(PERMISSIONS_REFRESH_EVENT, refresh);
      window.removeEventListener(SESSION_EXPIRED_EVENT, expire);
      window.removeEventListener(OTHER_EMPLOYEE_EVENT, leaveToOther);
      window.removeEventListener('pageshow', restored);
      for (const type of INPUT_EVENTS) window.removeEventListener(type, touch, { capture: true });
    };
  }, [refreshSession, forgetSession, leaveToOther]);

  // The only place a signed-in session begins in the browser: both ways through the second step
  // end here (TASK-0466).
  const openSession = (response: AuthResponse) => {
    const employee = publicEmployee(response.data);
    if (!employee || !Array.isArray(response.permissions))
      throw new Error('ข้อมูลบัญชีพนักงานจาก API ไม่ถูกต้อง');
    storeEmployee(employee);
    // Someone else may sign in on the sign-in page itself.
    if (session.owner && session.owner !== employee.employee_id) return leaveToOther();
    // Anything still on its way belongs to the session before this one.
    requestVersion.current += 1;
    session.version += 1;
    session.owner = employee.employee_id;
    owner.current = employee;
    setUser(employee);
    setPermissions(response.permissions);
    setSessionError(null);
    setIsExpired(false);
    setIsLoading(false);
    endExpiry(true);
  };

  /** For a change that ends every session and answers with a new cookie for this one. */
  const continueWithNewSession = async (change: () => Promise<void>) => {
    if (!user) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');
    // The old session dies before the answer arrives. A 401 for a request made with it is ignored
    // by the Axios client until then, and afterwards because its version is not the current one.
    session.changing = true;
    try {
      await change();
      session.version += 1;
      // Signed out, or in as someone else, in another tab meanwhile: the new cookie must not bring
      // this one back.
      if (readCachedEmployee()?.employee_id !== user.employee_id) {
        // The change itself is done, so a failed sign-out must not read as a failed change.
        await logout().catch(forgetSession);
      }
    } catch (error) {
      session.changing = false;
      // This session itself was over: the status check shows the sign-in as usual.
      if (axios.isAxiosError(error) && error.response?.status === 401) await refreshSession();
      throw error;
    }
    session.changing = false;
    await refreshSession();
  };

  const changePassword = (currentPassword: string, newPassword: string) =>
    continueWithNewSession(() =>
      authModel.changePassword(currentPassword, newPassword),
    );

  const confirmAuthenticatorChange = (code: string) =>
    continueWithNewSession(() => authModel.confirmAuthenticatorChange(code));

  const removePasskey = (passkeyId: string, proof: OwnerProof) =>
    continueWithNewSession(() => authModel.removePasskey(passkeyId, proof));

  return (
    <AuthContext.Provider
      value={{
        user,
        permissions,
        isLoading,
        sessionError,
        refreshSession,
        openSession,
        changePassword,
        confirmAuthenticatorChange,
        removePasskey,
        logout,
        forgetSession,
        isExpired,
        isAuthenticated: !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined)
    throw new Error('useAuth must be used within an AuthProvider');
  return context;
}
