'use client';

import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from 'react';
import axios from 'axios';
import Cookies from 'js-cookie';
import AuthModel from '@/models/auth-model';
import type { AuthResponse } from '@/types/auth';
import type { UserType } from '@/types/user';
import type { PermissionItem } from '@/types/permission';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  clearStoredSession,
  employeeFromStatus,
  publicEmployee,
  readCachedEmployee,
  storeEmployee,
  storeSession,
  tokenChange,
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
  logout: () => void;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);
const authModel = new AuthModel();

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserType | null>(null);
  const [permissions, setPermissions] = useState<PermissionItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const requestVersion = useRef(0);

  const logout = useCallback(() => {
    requestVersion.current += 1;
    clearStoredSession();
    setUser(null);
    setPermissions([]);
    setSessionError(null);
    setIsLoading(false);
  }, []);

  const refreshSession = useCallback(async () => {
    const version = ++requestVersion.current;
    const token = Cookies.get('token');
    if (!token) {
      logout();
      return;
    }
    try {
      const status = await authModel.getStatus();
      if (version !== requestVersion.current || Cookies.get('token') !== token)
        return;
      const employee = employeeFromStatus(status, readCachedEmployee());
      if (!employee) {
        logout();
        return;
      }
      storeEmployee(employee);
      setUser(employee);
      setPermissions(Object.values(status.user.permissions ?? {}));
      setSessionError(null);
    } catch (error) {
      if (version === requestVersion.current)
        setSessionError(getApiErrorMessage(error));
    } finally {
      if (version === requestVersion.current) setIsLoading(false);
    }
  }, [logout]);

  useEffect(() => {
    // Background refresh does not toggle loading or unmount a form draft.
    void Promise.resolve().then(refreshSession);
    const refresh = () => {
      void refreshSession();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener(PERMISSIONS_REFRESH_EVENT, refresh);
    window.addEventListener(SESSION_EXPIRED_EVENT, logout);
    return () => {
      requestVersion.current += 1;
      window.removeEventListener('focus', refresh);
      window.removeEventListener(PERMISSIONS_REFRESH_EVENT, refresh);
      window.removeEventListener(SESSION_EXPIRED_EVENT, logout);
    };
  }, [refreshSession, logout]);

  // The only place a signed-in session begins in the browser: both ways through the second step
  // end here (TASK-0466).
  const openSession = (response: AuthResponse) => {
    const employee = publicEmployee(response.data);
    if (
      !employee ||
      !response.access_token ||
      !Array.isArray(response.permissions)
    )
      throw new Error('ข้อมูลบัญชีพนักงานจาก API ไม่ถูกต้อง');
    // A status check still on its way belongs to the session before this one.
    requestVersion.current += 1;
    storeSession(response.access_token, employee);
    setUser(employee);
    setPermissions(response.permissions);
    setSessionError(null);
    setIsLoading(false);
  };

  /** For a change that ends every session and answers with a new token for this one. */
  const continueWithNewToken = async (
    change: () => Promise<{ access_token: string }>,
  ) => {
    if (!user) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบอีกครั้ง');
    // The old token dies before the answer arrives. A 401 for a request made with it is ignored by
    // the Axios client until then, and afterwards because it no longer matches the cookie.
    const before = Cookies.get('token');
    tokenChange.pending = true;
    try {
      const { access_token } = await change();
      // Signed out, or in as someone else, in another tab meanwhile: that one stands.
      if (Cookies.get('token') === before) storeSession(access_token, user);
    } catch (error) {
      tokenChange.pending = false;
      // This session itself was over: the status check signs out as usual.
      if (axios.isAxiosError(error) && error.response?.status === 401) await refreshSession();
      throw error;
    }
    tokenChange.pending = false;
    await refreshSession();
  };

  const changePassword = (currentPassword: string, newPassword: string) =>
    continueWithNewToken(() =>
      authModel.changePassword(currentPassword, newPassword),
    );

  const confirmAuthenticatorChange = (code: string) =>
    continueWithNewToken(() => authModel.confirmAuthenticatorChange(code));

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
        logout,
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
