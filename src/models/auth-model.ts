import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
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

/** Only what the API takes, whatever else the caller's object holds. */
const proofBody = (proof: OwnerProof) =>
  'passkey' in proof
    ? { password: proof.password, passkey: proof.passkey }
    : { password: proof.password, code: proof.code };

export default class AuthModel {
  async getLogin(loginDto: LoginDto): Promise<LoginStep> {
    const response = await axiosInstance.post<LoginStep>(
      '/auth/employee-login',
      loginDto,
    );
    return response.data;
  }

  // The second step of signing in. `step_token` works for the routes under employee-login only.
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

  async askForPasskey(
    step_token: string,
  ): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const response =
      await axiosInstance.post<PublicKeyCredentialRequestOptionsJSON>(
        '/auth/employee-login/passkey/options',
        { step_token },
      );
    return response.data;
  }

  async verifyPasskey(
    step_token: string,
    passkey: AuthenticationResponseJSON,
  ): Promise<AuthResponse> {
    const response = await axiosInstance.post<AuthResponse>(
      '/auth/employee-login/passkey',
      { step_token, passkey },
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

  // Changes the signed-in employee's own password. The answer sets a new session cookie: the old
  // one, like every other session the employee has, stops working at once.
  async changePassword(
    current_password: string,
    new_password: string,
  ): Promise<void> {
    await axiosInstance.post('/auth/change-password', {
      current_password,
      new_password,
    });
  }

  async getSecondFactor(): Promise<SecondFactorStatus> {
    const response = await axiosInstance.get<SecondFactorStatus>(
      '/auth/second-factor',
    );
    return response.data;
  }

  // The question whose answer stands in for the code in an OwnerProof.
  async askToConfirm(): Promise<PublicKeyCredentialRequestOptionsJSON> {
    const response =
      await axiosInstance.post<PublicKeyCredentialRequestOptionsJSON>(
        '/auth/second-factor/confirm/options',
      );
    return response.data;
  }

  async startPasskey(
    proof: OwnerProof,
  ): Promise<PublicKeyCredentialCreationOptionsJSON> {
    const response =
      await axiosInstance.post<PublicKeyCredentialCreationOptionsJSON>(
        '/auth/second-factor/passkeys/options',
        proofBody(proof),
      );
    return response.data;
  }

  async addPasskey(
    name: string,
    passkey: RegistrationResponseJSON,
  ): Promise<SecondFactorStatus> {
    const response = await axiosInstance.post<SecondFactorStatus>(
      '/auth/second-factor/passkeys',
      { name, passkey },
    );
    return response.data;
  }

  // Ends every other session, so the answer sets a new cookie like changePassword.
  async removePasskey(passkey_id: string, proof: OwnerProof): Promise<void> {
    await axiosInstance.post(
      `/auth/second-factor/passkeys/${passkey_id}/remove`,
      proofBody(proof),
    );
  }

  // The old app works until the new one is confirmed.
  async startAuthenticatorChange(
    proof: OwnerProof,
  ): Promise<AuthenticatorSetup> {
    const response = await axiosInstance.post<AuthenticatorSetup>(
      '/auth/second-factor/change',
      proofBody(proof),
    );
    return response.data;
  }

  // Ends every other session, so the answer sets a new cookie like changePassword.
  async confirmAuthenticatorChange(code: string): Promise<void> {
    await axiosInstance.post('/auth/second-factor/change/confirm', { code });
  }

  async renewRecoveryCodes(proof: OwnerProof): Promise<string[]> {
    const response = await axiosInstance.post<{ recovery_codes: string[] }>(
      '/auth/second-factor/recovery-codes',
      proofBody(proof),
    );
    return response.data.recovery_codes;
  }

  // Ends every session, this one included; the next sign-in sets the app up again.
  async clearSecondFactor(proof: OwnerProof): Promise<void> {
    await axiosInstance.post('/auth/second-factor/disable', proofBody(proof));
  }

  // Works on a session that has already run out: there is still a cookie to clear.
  async logout(): Promise<void> {
    await axiosInstance.post('/auth/logout');
  }

  async getStatus(): Promise<AuthStatus> {
    const response = await axiosInstance.get<AuthStatus>('/auth/status');
    return response.data;
  }
}
