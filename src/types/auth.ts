import type { PermissionItem } from './permission';
import type { UserType } from './user';

/** What a correct password earns: the second step, not a session (TASK-0466). */
export interface LoginStep {
  next_step: 'enroll' | 'verify';
  step_token: string;
}

export interface AuthenticatorSetup {
  secret: string;
  otpauth_uri: string;
}

/** The signed-in employee's own second step. */
export interface SecondFactorStatus {
  enabled_at: string;
  recovery_codes_left: number;
}

/** Every change to the second step asks who is there again. */
export interface OwnerProof {
  password: string;
  code: string;
}

export interface AuthResponse {
  data: UserType;
  access_token: string;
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
