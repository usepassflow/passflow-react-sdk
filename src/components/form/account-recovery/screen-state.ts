import type {
  AccountRecoveryIdentifier,
  AccountRecoverySecondFactor,
  AppSettings,
  PassflowPasswordPolicySettings,
} from '@passflow/core';
import type {
  LoginAccountRecoveryAdvice,
  LoginAccountRecoveryField,
  LoginAccountRecoveryOption,
  LoginAccountRecoveryProvider,
  LoginAccountRecoveryView,
  LoginScreenState,
  LoginTwoFactorCodeState,
  LoginTwoFactorMethodId,
} from '@/components/ui/login-screen';
import { providerLabel } from '@/components/ui/providers-box/provider-label';
import type { AccountRecoveryPhase, UseAccountRecoveryResult } from '@/hooks/use-account-recovery';
import { type AuthMethods, emailRegex, getAuthMethods, twoFactorResendLabel } from '@/utils';
import { recoveryMethodsOf } from '@/utils/recovery-methods';

export type AccountRecoveryContext = {
  appSettings: AppSettings;
  passwordPolicy: PassflowPasswordPolicySettings | null;
  /** The recovery code, token or second-factor code being typed. */
  code: string;
  onCodeChange: (code: string) => void;
  /** The kind of login the person chose to type. */
  field?: LoginAccountRecoveryField;
  onField: (field: LoginAccountRecoveryField) => void;
  /** The pressed button of a list, which shows the spinner. */
  picked?: LoginAccountRecoveryOption | LoginTwoFactorMethodId;
  onPick: (picked: LoginAccountRecoveryOption | LoginTwoFactorMethodId) => void;
  /** Goes to the login page. */
  onLeave: () => void;
  /** The app's own login form may not accept a passkey made on this page. */
  isPasskeyForThisPageOnly?: boolean;
};

export type AccountRecoveryScreenState = { title: string; subtitle?: string; state: LoginScreenState };

const TOTP_MIN_DIGITS = 6;

/** The removed kinds that are a provider with a name people know. */
const NAMED_PROVIDERS = new Set(
  'apple atlassian bitbucket discord dropbox facebook github gitlab google hubspot linear linkedin microsoft notion slack tiktok twitch twitter xero'.split(
    ' ',
  ),
);
const OWN_LOGINS = ['passkey', 'security_key', 'password'] as const;

const plainInfo = { kind: 'status', tone: 'info', infoIcon: 'info' } as const;

/** The logins of the app. An app that names none, as one with passkeys only, takes every kind. */
const fieldsOf = (methods: AuthMethods): LoginAccountRecoveryField[] => {
  const { hasSignInEmailMethods: email, hasSignInUsernameMethods: username, hasSignInPhoneMethods: phone } = methods;
  const fields: LoginAccountRecoveryField[] = [];
  if (email && username) fields.push('email_or_username');
  else if (email) fields.push('email');
  else if (username) fields.push('username');
  if (phone) fields.push('phone');
  return fields.length > 0 ? fields : ['email', 'phone', 'username'];
};

const adviceOf = ({ internal, fim, passkey }: AuthMethods): LoginAccountRecoveryAdvice => ({
  passkey,
  password: internal.email.password || internal.username.password || internal.phone.password,
  provider: fim.providers.length > 0,
});

export const accountRecoveryIdentifier = (field: LoginAccountRecoveryField, value: string): AccountRecoveryIdentifier => {
  if (field === 'phone') return { phone: value };
  if (field === 'email' || (field === 'email_or_username' && emailRegex.test(value))) return { email: value };
  return { username: value };
};

const removedProvidersOf = (removed: string[]): LoginAccountRecoveryProvider[] => {
  const providers = [...new Set(removed)].filter((kind) => !OWN_LOGINS.some((login) => login === kind));
  const named = providers.filter((kind) => NAMED_PROVIDERS.has(kind)).map((kind) => ({ name: providerLabel(kind) }));
  return named.length < providers.length ? [...named, {}] : named;
};

const factorIdOf = ({ method }: AccountRecoverySecondFactor): LoginTwoFactorMethodId =>
  method === 'recovery_code' ? 'recovery_codes' : method;

const factorLabelOf = ({ method, sent_to }: AccountRecoverySecondFactor): string => {
  if (method === 'totp') return 'Authenticator app';
  if (method === 'sms_otp') return sent_to ? `Text a code to ${sent_to}` : 'Text a code';
  return method === 'email_otp' ? 'Email a code' : 'Recovery code';
};

const KNOWN_FACTORS: string[] = ['totp', 'sms_otp', 'email_otp', 'recovery_code'];

/** The phase without the factors a newer server may add. With none left, only an administrator can help. */
export const withKnownFactors = (phase: AccountRecoveryPhase): AccountRecoveryPhase => {
  if (phase.kind !== 'second-factor') return phase;
  const factors = phase.factors.filter(({ method }) => KNOWN_FACTORS.includes(method));
  return factors.length > 0 ? { ...phase, factors } : { kind: 'admin-only', reason: 'no-factor' };
};

/** The words and the state of the screen for a step of the recovery. */
export const getAccountRecoveryScreen = (
  recovery: UseAccountRecoveryResult,
  context: AccountRecoveryContext,
): AccountRecoveryScreenState => {
  const { appSettings, passwordPolicy, code, onCodeChange, field, onField, picked, onPick, onLeave } = context;
  const { phase, who, error } = recovery;
  const busy = recovery.busy !== null;
  const isChecking = recovery.busy === 'check';
  const isSending = recovery.busy === 'send';
  const methods = getAuthMethods(appSettings.auth_strategies);
  const offered = recoveryMethodsOf(appSettings);
  const backToLogin = { label: 'Back to login', onClick: onLeave };
  const logIn = { label: 'Log in', onClick: onLeave };
  const startAgain = { label: 'Start again', onClick: recovery.startAgain };
  const back = { label: 'Back', onClick: recovery.back };

  const ownStep = (view: LoginAccountRecoveryView): LoginScreenState => ({
    kind: 'account-recovery',
    view,
    busy,
    error,
    testId: `account-recovery-${view.step}`,
  });

  const codeStep = (
    step: Pick<LoginTwoFactorCodeState, 'factor' | 'label' | 'onSubmit'> & Partial<LoginTwoFactorCodeState>,
  ): LoginScreenState => ({
    kind: 'two-factor-code',
    code,
    canSubmit: code.trim() !== '',
    busy: isChecking,
    alert: error ? { message: error, tone: 'error' } : undefined,
    submitLabel: 'Continue',
    busyLabel: 'Checking…',
    secondaryAction: back,
    autoFocus: true,
    testId: 'account-recovery-code',
    onCodeChange,
    ...step,
  });

  switch (phase.kind) {
    case 'who': {
      const fields = fieldsOf(methods);
      const shown = field ?? fields[0] ?? 'email';
      return {
        title: 'Get back into your account',
        state: ownStep({
          step: 'who',
          advice: adviceOf(methods),
          field: shown,
          otherFields: fields.filter((other) => other !== shown),
          onField,
          onSubmit: (value) => recovery.identify(accountRecoveryIdentifier(shown, value)),
          onBackToLogin: onLeave,
        }),
      };
    }
    case 'how':
      return {
        title: 'How can you prove it is you?',
        state: ownStep({
          step: 'how',
          options: [...offered, 'admin_token'],
          busyOption: busy ? (picked as LoginAccountRecoveryOption) : undefined,
          onSelect: (option) => {
            onPick(option);
            void recovery.chooseProof(option);
          },
          onBack: recovery.back,
        }),
      };
    case 'email-code': {
      const account =
        who && 'email' in who && who.email
          ? `${who.email} is the verified address of an account`
          : 'this account has a verified email address';
      return {
        title: 'Check your email',
        state: {
          kind: 'email-code',
          message: `If ${account}, a code is on its way. It works for ${phase.minutes} ${phase.minutes === 1 ? 'minute' : 'minutes'}.`,
          length: phase.codeLength,
          error,
          busy: isChecking,
          submitLabel: 'Continue',
          resend: {
            label: twoFactorResendLabel,
            restartKey: phase.recoveryId,
            busy: isSending,
            locksStep: true,
            onResend: () => void recovery.resendEmailCode(),
          },
          secondaryAction: back,
          testId: 'account-recovery-email-code',
          onSubmit: (typed) => void recovery.submitProof(typed),
        },
      };
    }
    case 'recovery-code':
    case 'token': {
      const isToken = phase.kind === 'token';
      return {
        title: isToken ? 'Enter your recovery token' : 'Enter a recovery code',
        state: codeStep({
          factor: { type: 'recovery' },
          label: isToken ? 'Recovery token' : 'Recovery code',
          onSubmit: () => void recovery.submitProof(code),
        }),
      };
    }
    case 'asked':
      return {
        title: 'We told the administrator',
        state: {
          ...plainInfo,
          message: 'If we found your account, an administrator got your request. They contact you to check that it is you.',
          primaryAction: backToLogin,
          testId: 'account-recovery-asked',
        },
      };
    case 'second-factor':
      return {
        title: 'One more check',
        subtitle: 'Your account has a second factor. Use one of these.',
        state: {
          kind: 'two-factor-methods',
          label: 'Second factors',
          options: phase.factors.map((factor) => ({ id: factorIdOf(factor), label: factorLabelOf(factor) })),
          autoFocus: true,
          busyId: busy ? (picked as LoginTwoFactorMethodId) : undefined,
          error,
          note: "A passkey or a security key can't be used here. You have none of these? Only an administrator can help.",
          secondaryAction: { label: 'Cancel', onClick: onLeave },
          testId: 'account-recovery-second-factor',
          onSelect: (id) => {
            const factor = phase.factors.find((one) => factorIdOf(one) === id);
            if (!factor) return;
            onPick(id);
            void recovery.chooseFactor(factor);
          },
        },
      };
    case 'second-factor-code': {
      const { factor, sent } = phase;
      const answer = {
        secondaryAction: { label: 'Use another way', onClick: recovery.back },
        onSubmit: () => void recovery.submitFactor(code),
      };
      const title = 'One more check';
      if (sent) {
        return {
          title,
          state: codeStep({
            ...answer,
            factor: { type: 'sent', digits: sent.code_length },
            label: `Code sent to ${sent.sent_to}`,
            canSubmit: code.length === sent.code_length,
            resend: {
              label: twoFactorResendLabel,
              restartKey: sent.challenge_id,
              busy: isSending,
              locksStep: true,
              onResend: () => void recovery.resendFactorCode(),
            },
          }),
        };
      }
      if (factor.method === 'recovery_code') {
        return { title, state: codeStep({ ...answer, factor: { type: 'recovery' }, label: 'Recovery code' }) };
      }
      return {
        title,
        state: codeStep({
          ...answer,
          factor: { type: 'totp-any-length' },
          label: 'Code from your authenticator app',
          canSubmit: code.length >= TOTP_MIN_DIGITS,
        }),
      };
    }
    case 'admin-only':
      return {
        title: 'Only an administrator can help',
        state: {
          ...plainInfo,
          message:
            phase.reason === 'no-factor'
              ? "Your account has a second factor, and we can't check it here. Ask an administrator for a recovery token."
              : "This app needs a second factor that you can't set up here. Nothing was changed on your account.",
          error,
          primaryAction: offered.includes('admin_request')
            ? { label: 'Ask an administrator', busy, onClick: () => void recovery.askAdmin() }
            : undefined,
          secondaryAction: backToLogin,
          testId: 'account-recovery-admin-only',
        },
      };
    case 'set-up': {
      const warns = context.isPasskeyForThisPageOnly === true;
      const passwordOnly = warns && phase.methods.includes('password');
      return {
        title: 'Set up a new login',
        state: ownStep({
          step: 'set-up',
          methods: passwordOnly ? ['password'] : phase.methods,
          passkeyWorks: warns && !passwordOnly ? 'this-page' : undefined,
          advice: adviceOf(methods),
          minutes: phase.minutes,
          onPasskey: () => void recovery.createPasskey(),
          onPassword: recovery.openPassword,
          onCancel: onLeave,
        }),
      };
    }
    case 'password':
      return {
        title: 'Set a password',
        state: {
          kind: 'new-password',
          passwordPolicy,
          error,
          busy,
          secondaryAction: back,
          testId: 'account-recovery-password',
          onSubmit: (password) => void recovery.setPassword(password),
        },
      };
    case 'done': {
      const { set_up, removed, recovery_codes_left } = phase.result;
      return {
        title: 'Your new login is ready',
        state: ownStep({
          step: 'done',
          setUp: set_up,
          removedLogins: OWN_LOGINS.filter((login) => removed.includes(login)),
          removedProviders: removedProvidersOf(removed),
          codesLeft: recovery_codes_left || undefined,
          needsAuthenticator: set_up === 'password' && phase.hadAuthenticator && !recovery_codes_left,
          onLogIn: onLeave,
        }),
      };
    }
    case 'ended':
      return phase.finishUnknown
        ? {
            title: "We can't tell if your new login was saved",
            state: {
              ...plainInfo,
              message: 'Try to log in with it first. If that does not work, start again.',
              primaryAction: logIn,
              secondaryAction: startAgain,
              testId: 'account-recovery-ended',
            },
          }
        : {
            title: 'This recovery has ended',
            state: {
              ...plainInfo,
              message: 'Start again to get back into your account.',
              primaryAction: startAgain,
              testId: 'account-recovery-ended',
            },
          };
    case 'incomplete':
      return {
        title: 'Your new login is saved',
        state: {
          ...plainInfo,
          message: 'Your new login method is saved, but an old one may still work. Contact the service.',
          primaryAction: logIn,
          testId: 'account-recovery-incomplete',
        },
      };
  }
};
