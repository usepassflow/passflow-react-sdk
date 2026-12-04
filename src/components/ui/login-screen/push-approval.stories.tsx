import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  pushApprovalAnswerFailedMessage,
  pushApprovalApprovedMessage,
  pushApprovalCannotApproveMessage,
  pushApprovalDecidedMessage,
  pushApprovalDeniedMessage,
  pushApprovalExpiredMessage,
  pushApprovalInvalidMessage,
  pushApprovalLastTryMessage,
  pushApprovalLoadFailedMessage,
  pushApprovalRateLimitedMessage,
  pushApprovalWrongNumberMessage,
} from '@/push/messages/approval';
import { LoginScreen } from './login-screen';
import type { LoginPushApprovalFormState, LoginScreenProps, LoginStatusState } from './types';

const handlers = { onNumberChange: fn(), onApprove: fn(), onDeny: fn(), onRetry: fn() };

const form = (overrides: Partial<LoginPushApprovalFormState> = {}): LoginScreenProps => ({
  chrome: { title: 'Approve sign-in' },
  state: {
    kind: 'push-approval',
    appName: 'Acme Portal',
    browser: 'Chrome 131',
    os: 'macOS',
    location: 'Lisbon, Portugal',
    ip: '203.0.113.24',
    requestedAt: 'Today at 10:42',
    number: '',
    testId: 'push-approval',
    onNumberChange: handlers.onNumberChange,
    onApprove: handlers.onApprove,
    onDeny: handlers.onDeny,
    ...overrides,
  },
});

const outcome = (state: Omit<LoginStatusState, 'kind'>): LoginScreenProps => ({
  chrome: { title: 'Sign-in request' },
  state: { kind: 'status', ...state },
});

/** The browser that received a push sign-in request: the request, the number from the sign-in screen, and the answers. */
const meta = {
  title: 'Components/LoginScreen/Push Approval',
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

/** The request is being read: only a progress message. */
export const Loading: Story = {
  args: { chrome: { title: 'Approve sign-in' }, state: { kind: 'push-approval', loading: true } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('Loading the sign-in request…');
  },
};

/** Where the sign-in came from, an empty number field, and the two answers. Approve waits for six digits. */
export const Form: Story = {
  args: form(),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const text of ['Acme Portal', 'Chrome 131', 'macOS', 'Lisbon, Portugal', '203.0.113.24', 'Today at 10:42']) {
      await expect(canvasElement).toHaveTextContent(text);
    }
    await expect(canvas.getByLabelText('Number from the sign-in screen')).toBeEnabled();
    await expect(canvas.getByRole('button', { name: 'Approve' })).toBeDisabled();

    await userEvent.type(canvas.getByLabelText('Number from the sign-in screen'), '4');
    await expect(handlers.onNumberChange).toHaveBeenLastCalledWith('4');
    await userEvent.click(canvas.getByRole('button', { name: "This wasn't me" }));
    await expect(handlers.onDeny).toHaveBeenCalledTimes(1);
  },
};

/** No location came with the request: its row is left out. */
export const FormNoLocation: Story = {
  args: form({ location: null }),
  play: async ({ canvasElement }) => {
    await expect(canvasElement).not.toHaveTextContent('Location');
  },
};

/** Six digits typed: Approve sends them. */
export const FormFilled: Story = {
  args: form({ number: '482190' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const approve = canvas.getByRole('button', { name: 'Approve' });
    await expect(approve).toBeEnabled();
    await userEvent.click(approve);
    await expect(handlers.onApprove).toHaveBeenCalledTimes(1);
  },
};

/** The number did not match: the field is cleared and marked, with the tries left. */
export const WrongNumber: Story = {
  args: form({ error: pushApprovalWrongNumberMessage(2) }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent("That number doesn't match. 2 tries left.");
    await expect(canvas.getByLabelText('Number from the sign-in screen')).toHaveAttribute('aria-invalid', 'true');
  },
};

/** One try left. */
export const WrongNumberLastTry: Story = {
  args: form({ error: pushApprovalWrongNumberMessage(1) }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent("That number doesn't match. 1 try left.");
  },
};

/** The answer could not be sent: the form stays, with the number, to send again. */
export const AnswerFailed: Story = {
  args: form({ number: '482190', error: pushApprovalAnswerFailedMessage }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushApprovalAnswerFailedMessage);
    await expect(canvas.getByRole('button', { name: 'Approve' })).toBeEnabled();
  },
};

/** An answer is in flight: the field and both answers are locked. */
export const Busy: Story = {
  args: form({ number: '482190', busy: true }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Sending your answer…');
    await expect(canvas.getByLabelText('Number from the sign-in screen')).toBeDisabled();
    await expect(canvas.getByRole('button', { name: 'Approve' })).toBeDisabled();
    await expect(canvas.getByRole('button', { name: "This wasn't me" })).toBeDisabled();
  },
};

export const Approved: Story = {
  args: outcome({ tone: 'success', message: pushApprovalApprovedMessage, testId: 'push-approval-approved' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(pushApprovalApprovedMessage);
  },
};

export const Denied: Story = {
  args: outcome({ tone: 'success', message: pushApprovalDeniedMessage, testId: 'push-approval-denied' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(pushApprovalDeniedMessage);
  },
};

/** Another tab or browser approved it first. */
export const AlreadyApproved: Story = {
  args: outcome({ tone: 'info', message: pushApprovalDecidedMessage('approved'), testId: 'push-approval-decided' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('This sign-in was already approved.');
  },
};

/** Another tab or browser refused it first. */
export const AlreadyRefused: Story = {
  args: outcome({ tone: 'info', message: pushApprovalDecidedMessage('denied'), testId: 'push-approval-decided' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('This sign-in was already refused.');
  },
};

/** Answered before, and the server did not say how. */
export const AlreadyAnswered: Story = {
  args: outcome({ tone: 'info', message: pushApprovalDecidedMessage(), testId: 'push-approval-decided' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent('This sign-in request was already answered.');
  },
};

export const Expired: Story = {
  args: outcome({ tone: 'error', message: pushApprovalExpiredMessage, testId: 'push-approval-expired' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(pushApprovalExpiredMessage);
  },
};

/** The third wrong number ended the request. */
export const LastTrySpent: Story = {
  args: outcome({ tone: 'error', message: pushApprovalLastTryMessage, testId: 'push-approval-expired' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(pushApprovalLastTryMessage);
  },
};

/** This browser holds no key the server accepts: nothing was sent. */
export const CannotApprove: Story = {
  args: outcome({ tone: 'disabled', message: pushApprovalCannotApproveMessage, testId: 'push-approval-cannot' }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvasElement).toHaveTextContent(pushApprovalCannotApproveMessage);
    await expect(canvas.queryByRole('button')).toBeNull();
  },
};

export const RateLimited: Story = {
  args: outcome({
    tone: 'error',
    message: pushApprovalRateLimitedMessage,
    recoverable: true,
    onRetry: handlers.onRetry,
    testId: 'push-approval-failed',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushApprovalRateLimitedMessage);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(handlers.onRetry).toHaveBeenCalledTimes(1);
  },
};

export const LoadFailed: Story = {
  args: outcome({
    tone: 'error',
    message: pushApprovalLoadFailedMessage,
    recoverable: true,
    onRetry: handlers.onRetry,
    testId: 'push-approval-failed',
  }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent(pushApprovalLoadFailedMessage);
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(handlers.onRetry).toHaveBeenCalledTimes(1);
  },
};

/** The link carries no request to read: nothing was sent. */
export const Invalid: Story = {
  args: outcome({ tone: 'error', message: pushApprovalInvalidMessage, testId: 'push-approval-invalid' }),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('alert')).toHaveTextContent(pushApprovalInvalidMessage);
  },
};
