import type { TwoFactorMethod } from '@passflow/core';
import type { FC } from 'react';
import { type TwoFactorPreferredMethodState, TwoFactorPreferredMethodView } from '@/components/ui';
import { useTwoFactorPreferredMethod } from '@/hooks';
import { serverErrorIdFrom, twoFactorTryAgainMessage } from '@/utils/auth-error';

// A user can hold both push methods, so each one says where the notification arrives.
const methodLabels: Partial<Record<TwoFactorMethod, string>> = {
  totp: 'Authenticator app',
  email_otp: 'Email code',
  sms_otp: 'Text message code',
  passkey: 'Passkey',
  push_fcm: 'Push notification (mobile app)',
  push_webpush: 'Push notification (browser)',
};

const saveErrorMessage = (saveError: unknown): string | null => {
  if (saveError === null) return null;
  return serverErrorIdFrom(saveError) === 'error.2fa.preferred_method.unavailable'
    ? 'This method cannot be used to sign in here. Choose another.'
    : twoFactorTryAgainMessage;
};

export type TwoFactorPreferredMethodFormProps = {
  /** Called after the server stored the choice; `null` is "no preference". */
  onChange?: (method: TwoFactorMethod | null) => void;
};

/**
 * Lets the signed-in user choose the second factor that sign-in offers first.
 */
export const TwoFactorPreferredMethodForm: FC<TwoFactorPreferredMethodFormProps> = ({ onChange }) => {
  const { methods, preferred, setPreferred, clearPreferred, refetch, isLoading, isSaving, isError, saveError } =
    useTwoFactorPreferredMethod();

  const select = async (method: TwoFactorMethod | null) => {
    if (method === preferred) return;
    const saved = method === null ? await clearPreferred() : await setPreferred(method);
    if (saved) onChange?.(method);
  };

  const state = ((): TwoFactorPreferredMethodState => {
    if (isLoading) return { kind: 'loading', message: 'Loading your sign-in methods...' };
    if (isError) {
      return {
        kind: 'failed',
        message: 'We could not load your sign-in methods. Try again.',
        retryLabel: 'Try again',
        onRetry: () => void refetch(),
      };
    }
    if (methods.length === 0) return { kind: 'empty', message: 'You have no two-factor method to choose from yet.' };
    return {
      kind: 'ready',
      label: 'Preferred sign-in method',
      none: { label: 'No preference', description: 'Sign-in picks the method.' },
      options: methods.map((method) => ({ method, label: methodLabels[method] ?? method })),
      preferred,
      busy: isSaving,
      error: saveErrorMessage(saveError),
      onSelect: (method) => void select(method),
    };
  })();

  return <TwoFactorPreferredMethodView state={state} />;
};
