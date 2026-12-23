import axiosInstance from '@/lib/axios';
import type {
  AuthenticatorSetup,
  AuthResponse,
  AuthStatus,
  LoginStep,
  OwnerProof,
  SecondFactorStatus,
} from '@/types/auth';

interface LoginDto {
  username: string;
  password: string;
}

export default class AuthModel {
  async getLogin(loginDto: LoginDto): Promise<LoginStep> {
    const response = await axiosInstance.post<LoginStep>(
      '/auth/employee-login',
      loginDto,
    );
    return response.data;
  }

  // The second step of signing in. `step_token` works for these three routes only.
  async verifySecondStep(
    step_token: string,
    code: string,
  ): Promise<AuthResponse> {
    const response = await axiosInstance.post<AuthResponse>(
      '/auth/employee-login/verify',
      { step_token, code },
    );
    return response.data;
  }

  async startEnrollment(step_token: string): Promise<AuthenticatorSetup> {
    const response = await axiosInstance.post<AuthenticatorSetup>(
      '/auth/employee-login/enroll',
      { step_token },
    );
    return response.data;
  }

  async confirmEnrollment(
    step_token: string,
    code: string,
  ): Promise<AuthResponse> {
    const response = await axiosInstance.post<AuthResponse>(
      '/auth/employee-login/enroll/confirm',
      { step_token, code },
    );
    return response.data;
  }

  // Changes the signed-in employee's own password. The answer carries a new token: the old one,
  // like every other session the employee has, stops working at once.
  async changePassword(
    current_password: string,
    new_password: string,
  ): Promise<{ access_token: string }> {
    const response = await axiosInstance.post<{ access_token: string }>(
      '/auth/change-password',
      { current_password, new_password },
    );
    return response.data;
  }

  async getSecondFactor(): Promise<SecondFactorStatus> {
    const response = await axiosInstance.get<SecondFactorStatus>(
      '/auth/second-factor',
    );
    return response.data;
  }

  // The old app works until the new one is confirmed.
  async startAuthenticatorChange({
    password,
    code,
  }: OwnerProof): Promise<AuthenticatorSetup> {
    const response = await axiosInstance.post<AuthenticatorSetup>(
      '/auth/second-factor/change',
      { password, code },
    );
    return response.data;
  }

  // Ends every other session, so the answer carries a new token like changePassword.
  async confirmAuthenticatorChange(
    code: string,
  ): Promise<{ access_token: string }> {
    const response = await axiosInstance.post<{ access_token: string }>(
      '/auth/second-factor/change/confirm',
      { code },
    );
    return response.data;
  }

  async renewRecoveryCodes({ password, code }: OwnerProof): Promise<string[]> {
    const response = await axiosInstance.post<{ recovery_codes: string[] }>(
      '/auth/second-factor/recovery-codes',
      { password, code },
    );
    return response.data.recovery_codes;
  }

  // Ends every session, this one included; the next sign-in sets the app up again.
  async clearSecondFactor({ password, code }: OwnerProof): Promise<void> {
    await axiosInstance.post('/auth/second-factor/disable', { password, code });
  }

  async getStatus(): Promise<AuthStatus> {
    const response = await axiosInstance.get<AuthStatus>('/auth/status');
    return response.data;
  }
}
