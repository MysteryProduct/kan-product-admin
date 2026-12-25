import type { AuthenticationResponseJSON } from '@simplewebauthn/browser';
import type { PermissionItem } from './permission';
import type { UserType } from './user';

/** What a correct password earns: the second step, not a session (TASK-0466). */
export interface LoginStep {
  next_step: 'enroll' | 'verify';
  step_token: string;
  /** The device proves who is there; the app's codes no longer count (TASK-0488). */
  has_passkey?: boolean;
}

export interface AuthenticatorSetup {
  secret: string;
  otpauth_uri: string;
}

export interface Passkey {
  passkey_id: string;
  passkey_name: string;
  /** Kept by the employee's Apple, Google or other account, so other devices of theirs have it too. */
  synced: boolean;
  created_at: string;
  last_used_at: string | null;
}

/** The signed-in employee's own second step. */
export interface SecondFactorStatus {
  enabled_at: string;
  recovery_codes_left: number;
  passkeys: Passkey[];
}

/** Every change to the second step asks who is there again. */
export type OwnerProof = { password: string } & (
  | { code: string }
  | { passkey: AuthenticationResponseJSON }
);

export interface AuthResponse {
  data: UserType;
  permissions: PermissionItem[];
  /** Shown once, when the app has just been set up. */
  recovery_codes?: string[];
  /** Present when a recovery code was used to sign in. */
  recovery_codes_left?: number;
}

export interface AuthStatus {
  status: string;
  user: {
    sub: string;
    username?: string;
    login_type: string;
    license_id?: string;
    permissions?: Record<string, PermissionItem>;
  };
}
