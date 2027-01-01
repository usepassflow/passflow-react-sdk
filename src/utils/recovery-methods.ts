import type { AppSettings } from '@passflow/core';

const KNOWN_METHODS: string[] = ['email_code', 'recovery_code', 'admin_request'];

/** The ways to start an account recovery that the app offers and this version knows. */
export const recoveryMethodsOf = (settings: AppSettings | undefined | null) =>
  (settings?.recovery?.methods ?? []).filter((method) => KNOWN_METHODS.includes(method));
