import { SIGNED_IN_MESSAGE } from '@/components/form/signed-in';
import {
  getTwoFactorRecoveryCodesScreen,
  getTwoFactorSetupCodeScreen,
  getTwoFactorSetupStartScreen,
} from '@/components/form/two-factor-setup/setup-screen';
import type { LoginScreenAction, LoginScreenProps } from '@/components/ui';
import type { TwoFactorSignInMethod } from '@/hooks';
import { TWO_FACTOR_LINK_MAX_SENDS, type UseTwoFactorEnrollmentReturn } from '@/hooks/use-two-factor-enrollment';
import {
  twoFactorBackToSignInLabel,
  twoFactorMethodsListLabel,
  twoFactorMethodsSubtitle,
  twoFactorNotEnabledMessage,
  twoFactorNoUsableMethodMessage,
  twoFactorSignInLabel,
  twoFactorSignInMethodLabels,
} from '@/utils';

const TITLE = 'Two-Factor Authentication';

const loadingScreen: LoginScreenProps = {
  chrome: { title: TITLE },
  state: { kind: 'status', tone: 'working', message: 'Checking your sign-in...', testId: 'two-factor-loading' },
};

const SETUP_UNAVAILABLE = 'Two-factor authentication cannot be set up for your account here. Contact your administrator.';

const unavailableScreen = (message: string, backToSignIn: LoginScreenAction): LoginScreenProps => ({
  chrome: { title: TITLE },
  state: {
    kind: 'status',
    tone: 'disabled',
    message,
    testId: 'two-factor-unavailable',
    secondaryAction: backToSignIn,
  },
});

const readFailedScreen = (onRetry: () => void, backToSignIn: LoginScreenAction): LoginScreenProps => ({
  chrome: { title: TITLE },
  state: {
    kind: 'status',
    tone: 'error',
    message: 'We could not continue your sign-in. Try again.',
    recoverable: true,
    testId: 'two-factor-read-failed',
    onRetry,
    secondaryAction: backToSignIn,
  },
});

/** Where the sign-in is once the enrolment says `verify`. */
export type TwoFactorChallengeStep =
  | { kind: 'challenging' }
  | { kind: 'not_enabled' }
  | { kind: 'failed' }
  /** The form of the challenge's method. `notice` says why a switch did not happen. */
  | { kind: 'answer'; notice?: string }
  /** The other methods. `busyId` is the one being switched to. */
  | { kind: 'choosing'; busyId?: TwoFactorSignInMethod; error?: string };

type TwoFactorChallengeScreenOptions = {
  offeredMethods: readonly TwoFactorSignInMethod[];
  onRetry: () => void;
  onSelect: (method: TwoFactorSignInMethod) => void;
  /** Back to the current method's form; absent when that method cannot be used here. */
  onBack?: () => void;
  onBackToSignIn: () => void;
};

/** The screen for the challenge step; null on `answer`, which the form of the method draws. */
export const getTwoFactorChallengeScreenProps = (
  step: TwoFactorChallengeStep,
  { offeredMethods, onRetry, onSelect, onBack, onBackToSignIn }: TwoFactorChallengeScreenOptions,
): LoginScreenProps | null => {
  const backToSignIn: LoginScreenAction = { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn };

  switch (step.kind) {
    case 'answer':
      return null;

    case 'challenging':
      return loadingScreen;

    case 'not_enabled':
      return {
        chrome: { title: TITLE },
        state: {
          kind: 'status',
          tone: 'error',
          message: twoFactorNotEnabledMessage,
          testId: 'two-factor-not-enabled',
          secondaryAction: backToSignIn,
        },
      };

    case 'failed':
      return readFailedScreen(onRetry, backToSignIn);

    case 'choosing':
      if (offeredMethods.length === 0) return unavailableScreen(twoFactorNoUsableMethodMessage, backToSignIn);
      return {
        chrome: { title: TITLE, subtitle: twoFactorMethodsSubtitle },
        state: {
          kind: 'two-factor-methods',
          label: twoFactorMethodsListLabel,
          options: offeredMethods.map((id) => ({ id, label: twoFactorSignInMethodLabels[id] })),
          busyId: step.busyId,
          error: step.error,
          secondaryAction: onBack ? { label: 'Back', onClick: onBack } : backToSignIn,
          autoFocus: true,
          testId: 'two-factor-methods',
          onSelect,
        },
      };
  }
};

/** The screen for the enrolment state; null on `verify`, which the challenge step decides. */
export const getTwoFactorEnrollmentScreenProps = (
  enrollment: UseTwoFactorEnrollmentReturn,
  onBackToSignIn: () => void,
): LoginScreenProps | null => {
  const { screen } = enrollment;
  const backToSignIn: LoginScreenAction = { label: twoFactorBackToSignInLabel, onClick: onBackToSignIn };

  switch (screen.kind) {
    case 'verify':
      return null;

    case 'loading':
      return loadingScreen;

    case 'email_link':
      return {
        chrome: { title: 'Set Up Two-Factor Authentication' },
        state: {
          kind: 'status',
          tone: 'info',
          message: screen.sent
            ? 'Check your email for a link to set up two-factor authentication. After you set it up, sign in again.'
            : 'Your account needs two-factor authentication. We can email you a link to set it up.',
          error: screen.error,
          testId: 'two-factor-email-link',
          primaryAction:
            screen.busy || screen.sends < TWO_FACTOR_LINK_MAX_SENDS
              ? {
                  label: screen.busy ? 'Sending...' : screen.sent ? 'Send again' : 'Email me a setup link',
                  busy: screen.busy,
                  onClick: () => void enrollment.sendLink(),
                }
              : undefined,
          secondaryAction: backToSignIn,
        },
      };

    case 'direct':
      if (screen.step === 'codes') {
        return getTwoFactorRecoveryCodesScreen({
          codes: screen.codes,
          busy: screen.busy,
          error: screen.error,
          onContinue: () => void enrollment.finish(),
        });
      }
      if (screen.step === 'code' && screen.data) {
        return getTwoFactorSetupCodeScreen({
          data: screen.data,
          notice: screen.notice,
          busy: screen.busy,
          error: screen.error,
          secondaryAction: backToSignIn,
          onSubmit: (code) => void enrollment.confirm(code),
        });
      }
      return getTwoFactorSetupStartScreen({
        busy: screen.busy,
        error: screen.error,
        secondaryAction: backToSignIn,
        onStart: () => void enrollment.begin(),
      });

    case 'unavailable':
      return unavailableScreen(SETUP_UNAVAILABLE, backToSignIn);

    case 'ended':
      return {
        chrome: { title: TITLE },
        state: {
          kind: 'status',
          tone: 'error',
          message: screen.message,
          testId: 'two-factor-ended',
          primaryAction: { label: twoFactorSignInLabel, onClick: onBackToSignIn },
        },
      };

    case 'read_failed':
      return readFailedScreen(() => void enrollment.read(), backToSignIn);

    case 'finished':
      return {
        chrome: { title: TITLE },
        state: { kind: 'status', tone: 'success', message: SIGNED_IN_MESSAGE, testId: 'two-factor-finished' },
      };
  }
};
