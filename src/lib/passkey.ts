import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  WebAuthnError,
} from '@simplewebauthn/browser';
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser';

/** The device gave no passkey: nothing was sent, and trying again is safe. */
export class NoPasskeyError extends Error {}

/** Call it in the browser only. */
export const canUsePasskeys = () => browserSupportsWebAuthn();

/** Opens the device's own window and waits for a passkey. */
export async function provePasskey(options: PublicKeyCredentialRequestOptionsJSON) {
  try {
    return await startAuthentication({ optionsJSON: options });
  } catch {
    // Browsers say the same for "cancelled", "timed out" and "no such passkey here".
    throw new NoPasskeyError('ยังไม่ได้ยืนยัน ลองใหม่ หรือใช้รหัสสำรอง');
  }
}

/** Opens the device's own window and waits for it to make a passkey. */
export async function createPasskey(options: PublicKeyCredentialCreationOptionsJSON) {
  try {
    return await startRegistration({ optionsJSON: options });
  } catch (error) {
    const known = error instanceof WebAuthnError && error.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED';
    throw new NoPasskeyError(known ? 'เครื่องนี้มี passkey ของบัญชีนี้แล้ว' : 'ยังไม่ได้สร้าง passkey ลองใหม่ได้');
  }
}

export const closePasskeyPrompt = () => WebAuthnAbortService.cancelCeremony();

/** A first name for a new passkey, which the employee can change. */
export function deviceName({ userAgent, maxTouchPoints }: Pick<Navigator, 'userAgent' | 'maxTouchPoints'>): string {
  if (/iPhone/.test(userAgent)) return 'iPhone';
  // An iPad calls itself a Mac; no Mac has a touch screen.
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return 'iPad';
  if (/Android/.test(userAgent)) return 'โทรศัพท์ Android';
  if (/Windows/.test(userAgent)) return 'คอมพิวเตอร์ Windows';
  if (/Macintosh/.test(userAgent)) return 'Mac';
  return 'คอมพิวเตอร์';
}
