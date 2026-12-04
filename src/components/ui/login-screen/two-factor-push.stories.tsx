import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  pushSignInAgainLabel,
  pushSignInExpiredMessage,
  pushSignInFailedMessage,
  pushSignInRefusedMessage,
  pushSignInResendFailedMessage,
  pushSignInResendingLabel,
  pushSignInResendLabel,
  pushSignInSubtitle,
  pushSignInUnavailableMessage,
} from '@/push/messages/sign-in';
import {
  twoFactorBackToSignInLabel,
  twoFactorRateLimitedMessage,
  twoFactorSignInOverMessage,
  twoFactorSigningInAsLabel,
  twoFactorUseAnotherWayLabel,
  twoFactorUseAnotherWayPrompt,
} from '@/utils/auth-error';
import { LoginScreen } from './login-screen';
import type { LoginScreenProps, LoginStatusState, LoginTwoFactorPushState } from './types';

const handlers = { onAlternate: fn(), onBackToSignIn: fn(), onResend: fn(), onRetry: fn() };

const chrome = { title: 'Two-Factor Authentication', subtitle: pushSignInSubtitle };

const waiting = (overrides: Partial<LoginTwoFactorPushState> = {}): LoginScreenProps => ({
  chrome,
  state: {
    kind: 'two-factor-push',
    number: '482190',
    secondsLeft: 118,
    phase: 'waiting',
    account: { prompt: twoFactorSigningInAsLabel, hint: 'h***@example.com' },
    alternate: { prompt: twoFactorUseAnotherWayPrompt, label: twoFactorUseAnotherWayLabel, onClick: handlers.onAlternate },
    secondaryAction: { label: twoFactorBackToSignInLabel, onClick: handlers.onBackToSignIn },
    testId: 'two-factor-push',
    ...overrides,
  },
});

const outcome = (state: Omit<LoginStatusState, 'kind'>): LoginScreenProps => ({
  chrome,
  state: { kind: 'status', ...state },
});

const backToSignIn = { label: twoFactorBackToSignInLabel, onClick: handlers.onBackToSignIn };
const useAnotherWay = { label: twoFactorUseAnotherWayLabel, onClick: handlers.onAlternate };

/** The sign-in screen waiting while the user approves on another browser, and every way that wait ends. */
const meta = {
  title: 'Components/LoginScreen/Two Factor Push',
  component: LoginScreen,
  parameters: {
    controls: { disable: true },
  },
  beforeEach: () => {
    for (const handler of Object.values(handlers)) handler.mockClear();
  },
} satisfies Meta<typeof LoginScreen>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The request went out: the number to type on the other browser, its countdown, and the ways out. */
export const Waiting: Story = {
  args: waiting(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent('Signing in as h***@example.com');
    await expect(canvas.getByRole('img', { name: 'Number to enter: 4 8 2 1 9 0' })).toHaveTextContent('482190');
    await expect(canvas.getByRole('timer')).toHaveTextContent('Expires in 1:58');
    await expect(canvas.getByRole('status')).toHaveTextContent('Waiting for your approval…');

    await userEvent.click(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel }));
    await expect(handlers.onAlternate).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: twoFactorBackToSignInLabel }));
    await expect(handlers.onBackToSignIn).toHaveBeenCalledTimes(1);
  },
};

/** Under a minute left: the countdown keeps two digits of seconds. */
export const WaitingLastMinute: Story = {
  args: waiting({ secondsLeft: 42 }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('timer')).toHaveTextContent('Expires in 0:42');
  },
};

/** No other method is on offer: only the way back to sign in. */
export const WaitingNoAlternate: Story = {
  args: waiting({ alternate: undefined }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: twoFactorUseAnotherWayLabel })).toBeNull();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeEnabled();
  },
};

/** The other browser approved and the sign-in is being finished: the ways out are locked. */
export const Verifying: Story = {
  args: waiting({ phase: 'verifying', secondsLeft: 87 }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Finishing sign-in…');
    await expect(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeDisabled();
  },
};

/** The other browser refused: this login is over, so the only way on is a new sign-in. */
export const Refused: Story = {
  args: outcome({
    tone: 'error',
    message: pushSignInRefusedMessage,
    primaryAction: { label: pushSignInAgainLabel, onClick: handlers.onBackToSignIn },
    testId: 'two-factor-push-refused',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushSignInRefusedMessage);
    await userEvent.click(canvas.getByRole('button', { name: pushSignInAgainLabel }));
    await expect(handlers.onBackToSignIn).toHaveBeenCalledTimes(1);
  },
};

/** The request ran out of time: send a new one, or use another way. */
export const Expired: Story = {
  args: outcome({
    tone: 'info',
    message: pushSignInExpiredMessage,
    primaryAction: { label: pushSignInResendLabel, onClick: handlers.onResend },
    secondaryAction: useAnotherWay,
    testId: 'two-factor-push-expired',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(pushSignInExpiredMessage);
    await userEvent.click(canvas.getByRole('button', { name: pushSignInResendLabel }));
    await expect(handlers.onResend).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel }));
    await expect(handlers.onAlternate).toHaveBeenCalledTimes(1);
  },
};

/** A new request is being sent: both actions are locked. */
export const ExpiredSending: Story = {
  args: outcome({
    tone: 'info',
    message: pushSignInExpiredMessage,
    primaryAction: { label: pushSignInResendingLabel, busy: true, onClick: handlers.onResend },
    secondaryAction: useAnotherWay,
    testId: 'two-factor-push-expired',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: pushSignInResendingLabel })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel })).toBeDisabled();
  },
};

/** The new request could not be sent: the failure shows beside the notice, and both actions work again. */
export const ExpiredResendFailed: Story = {
  args: outcome({
    tone: 'info',
    message: pushSignInExpiredMessage,
    error: pushSignInResendFailedMessage,
    primaryAction: { label: pushSignInResendLabel, onClick: handlers.onResend },
    secondaryAction: backToSignIn,
    testId: 'two-factor-push-expired',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushSignInResendFailedMessage);
    await expect(canvas.getByRole('button', { name: pushSignInResendLabel })).toBeEnabled();
    await expect(canvas.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeEnabled();
  },
};

/** Push approval cannot be used from here: use another way, or go back. */
export const Unavailable: Story = {
  args: outcome({
    tone: 'disabled',
    message: pushSignInUnavailableMessage,
    primaryAction: useAnotherWay,
    secondaryAction: backToSignIn,
    testId: 'two-factor-push-unavailable',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent(pushSignInUnavailableMessage);
    await userEvent.click(canvas.getByRole('button', { name: twoFactorUseAnotherWayLabel }));
    await expect(handlers.onAlternate).toHaveBeenCalledTimes(1);
  },
};

/** The approval came but the sign-in could not be finished: try again. */
export const Failed: Story = {
  args: outcome({
    tone: 'error',
    message: pushSignInFailedMessage,
    recoverable: true,
    onRetry: handlers.onRetry,
    secondaryAction: backToSignIn,
    testId: 'two-factor-push-failed',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushSignInFailedMessage);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(handlers.onRetry).toHaveBeenCalledTimes(1);
  },
};

/** Too many attempts: this login is locked, so only the way back is left. */
export const RateLimited: Story = {
  args: outcome({
    tone: 'error',
    message: twoFactorRateLimitedMessage,
    secondaryAction: backToSignIn,
    testId: 'two-factor-push-failed',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(twoFactorRateLimitedMessage);
    await expect(canvas.queryByRole('button', { name: 'Try again' })).toBeNull();
  },
};

/** The sign-in itself ended while waiting: only a new sign-in goes on. */
export const SignInOver: Story = {
  args: outcome({
    tone: 'info',
    message: twoFactorSignInOverMessage,
    primaryAction: { label: pushSignInAgainLabel, onClick: handlers.onBackToSignIn },
    testId: 'two-factor-push-ended',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(twoFactorSignInOverMessage);
    await expect(canvas.getByRole('button', { name: pushSignInAgainLabel })).toBeEnabled();
  },
};
