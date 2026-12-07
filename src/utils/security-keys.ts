import type { AppSettings, PassflowSecurityKeyIdentifier, SecurityKeysSetting } from '@passflow/core';
import { phone } from 'phone';
import type { LoginCredentialsValues } from '@/components/ui/login-screen/types';
import { emailRegex } from './validation-schemas';

type SecurityKeysSettings = Pick<AppSettings, 'security_keys'> | null | undefined;

/** The app's security-key setting. A server that does not report it means `second_factor`. */
export const securityKeysSettingOf = (settings: SecurityKeysSettings): SecurityKeysSetting =>
  settings?.security_keys ?? 'second_factor';

/** Sign-in and sign-up with a security key: only for `sign_in`, and only with the passkey strategy on. */
export const canSignInWithSecurityKey = (settings: SecurityKeysSettings, passkey: boolean): boolean =>
  passkey && securityKeysSettingOf(settings) === 'sign_in';

/** The security keys list where users manage passkeys: hidden only for `off`. */
export const canManageSecurityKeys = (settings: SecurityKeysSettings): boolean => securityKeysSettingOf(settings) !== 'off';

/**
 * Exactly one identifier from what the user typed, chosen by the screen's current method: on the phone method a valid
 * number in E.164 (the value the password sign-in sends), otherwise an email, or a username when the app allows one.
 * `null` when nothing usable was typed.
 */
export const securityKeyIdentifierFrom = (
  values: LoginCredentialsValues,
  allowUsername: boolean,
): PassflowSecurityKeyIdentifier | null => {
  if (values.method === 'phone') {
    const validatedPhone = phone(values.phone);
    return validatedPhone.isValid ? { phone: validatedPhone.phoneNumber } : null;
  }
  const typed = values.emailOrUsername;
  if (emailRegex.test(typed)) return { email: typed };
  if (allowUsername && values.method === 'email_or_username' && typed.length > 0) return { username: typed };
  return null;
};
