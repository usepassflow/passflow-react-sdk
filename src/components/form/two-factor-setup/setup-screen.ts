import type { TwoFactorCodeMethod, TwoFactorSetupResponse } from '@passflow/core';
import type { LoginScreenAction, LoginScreenProps } from '@/components/ui';

const DEFAULT_DIGITS = 6;

type SetupScreenStatus = {
  busy: boolean;
  error?: string | null;
};

type StartScreenProps = SetupScreenStatus & {
  secondaryAction?: LoginScreenAction;
  otherAction?: LoginScreenAction;
  onStart: () => void;
};

type CodeScreenProps = SetupScreenStatus & {
  data: TwoFactorSetupResponse;
  /** Used when the server named no digit count. */
  fallbackDigits?: number;
  /** Tells the user something without marking the code invalid. An `error` takes its place. */
  notice?: string;
  secondaryAction?: LoginScreenAction;
  onSubmit: (code: string) => void;
};

type RecoveryCodesScreenProps = SetupScreenStatus & {
  codes: string[];
  /** The emailed or texted code the codes stand in for; without it, the authenticator app. */
  via?: TwoFactorCodeMethod;
  onContinue: () => void;
};

const recoveryCodesFor = (via?: TwoFactorCodeMethod): string => {
  if (via === 'email_otp') return "Store these codes in a safe place. You'll need them if you can't get the code we email you.";
  if (via === 'sms_otp') return "Store these codes in a safe place. You'll need them if you can't get the code we text you.";
  return "Store these codes in a safe place. You'll need them if you lose access to your authenticator.";
};

export const RECOVERY_CODES_FILE_NAME = 'passflow-recovery-codes.txt';

/** The text file's contents: a header line, then one code per line. */
export const recoveryCodesFileText = (codes: string[]): string =>
  ['Passflow recovery codes. Each code can be used once to sign in.', '', ...codes, ''].join('\n');

/** Saves the codes as a text file, made in the browser. */
export const downloadRecoveryCodes = (codes: string[]): void => {
  const url = URL.createObjectURL(new Blob([recoveryCodesFileText(codes)], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = RECOVERY_CODES_FILE_NAME;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
};

/** Direct enrolment and the setup link page share these, so both look the same. */
export const getTwoFactorSetupStartScreen = ({
  busy,
  error,
  secondaryAction,
  otherAction,
  onStart,
}: StartScreenProps): LoginScreenProps => ({
  chrome: {
    title: 'Enable Two-Factor Authentication',
    subtitle: 'Add an extra layer of security to your account',
  },
  state: {
    kind: 'two-factor-setup',
    step: 'start',
    startLabel: 'Get Started',
    busyLabel: 'Loading...',
    busy,
    error,
    secondaryAction,
    otherAction,
    testId: 'two-factor-setup-start',
    onStart,
  },
});

/** The start step for a link that replaces the authenticator the user already has. */
export const getTwoFactorSetupReplaceStartScreen = (props: StartScreenProps): LoginScreenProps => ({
  ...getTwoFactorSetupStartScreen(props),
  chrome: {
    title: 'Set Up a New Authenticator',
    subtitle: 'Your administrator sent you this link to replace your authenticator app.',
  },
});

/** A user with two-factor authentication on: shown instead of the start step. */
export const getTwoFactorSetupEnrolledScreen = (): LoginScreenProps => ({
  chrome: { title: 'Two-Factor Authentication' },
  state: {
    kind: 'status',
    tone: 'success',
    message: 'Two-factor authentication is on for your account.',
    detail: 'You will be asked for a code from your authenticator app when you sign in.',
    testId: 'two-factor-setup-enrolled',
  },
});

export const getTwoFactorSetupCodeScreen = ({
  data,
  fallbackDigits = DEFAULT_DIGITS,
  notice,
  busy,
  error,
  secondaryAction,
  onSubmit,
}: CodeScreenProps): LoginScreenProps => {
  const digits = data.totp_digits ?? fallbackDigits;

  return {
    chrome: data.qr_code
      ? {
          title: 'Scan QR Code',
          subtitle: 'Scan this code with your authenticator app (Google Authenticator, Authy, etc.)',
        }
      : {
          title: 'Add Your Authenticator',
          subtitle: 'Add this key to your authenticator app (Google Authenticator, Authy, etc.)',
        },
    state: {
      kind: 'two-factor-setup',
      step: 'code',
      qrCode: data.qr_code,
      qrAlt: '2FA QR Code',
      secret: data.secret,
      secretLabel: 'Enter this key in your authenticator app.',
      showSecretLabel: "Can't scan? Enter code manually",
      hideSecretLabel: 'Hide manual code',
      digits,
      codeLabel: `Enter the ${digits}-digit code from your app to confirm:`,
      submitLabel: 'Confirm & Enable',
      busyLabel: 'Confirming...',
      busy,
      alert: error ? { message: error, tone: 'error' } : notice ? { message: notice, tone: 'info' } : undefined,
      secondaryAction,
      testId: 'two-factor-setup-code',
      onSubmit,
    },
  };
};

export const getTwoFactorRecoveryCodesScreen = ({
  codes,
  via,
  busy,
  error,
  onContinue,
}: RecoveryCodesScreenProps): LoginScreenProps => ({
  chrome: {
    title: 'Save Your Recovery Codes',
    subtitle: recoveryCodesFor(via),
  },
  state: {
    kind: 'two-factor-recovery-codes',
    warning: 'These codes will only be shown once. Make sure to save them!',
    codes,
    copyLabel: 'Copy to Clipboard',
    downloadLabel: 'Download',
    continueLabel: "I've Saved These Codes",
    busyLabel: 'Finishing sign-in...',
    busy,
    error,
    testId: 'two-factor-recovery-codes',
    onCopy: () => void navigator.clipboard.writeText(codes.join('\n')),
    onDownload: () => downloadRecoveryCodes(codes),
    onContinue,
  },
});
