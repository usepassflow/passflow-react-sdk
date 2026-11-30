import {
  ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID,
  ENTERPRISE_EMAIL_INVALID_ERROR_ID,
  ENTERPRISE_NO_CONNECTION_ERROR_ID,
  ENTERPRISE_START_INPUT_ERROR_ID,
  PassflowError,
  PassflowEvent,
} from '@passflow/core';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initialState, PassflowContext } from '@/context/passflow-context';
import {
  enterpriseConnectionAmbiguousMessage,
  enterpriseContinueLabel,
  enterpriseEmailInvalidMessage,
  enterpriseEmailLabel,
  enterpriseEmailStepSubtitle,
  enterpriseEmailStepTitle,
  enterpriseNotAvailableMessage,
  enterprisePickerTitle,
  enterpriseStartInputMessage,
  enterpriseUseDifferentEmailLabel,
  twoFactorBackToSignInLabel,
} from '@/utils/auth-error';

type Connection = { id: string; name: string; provider: string };
type Subscriber = { onAuthChange: (eventType: PassflowEvent, payload?: unknown) => void };

const emailPassword = {
  type: 'internal',
  strategy: { identity: 'email', challenge: 'password', transport: 'none' },
};

let connections: Connection[] | undefined;
const appSettings = () => ({ auth_strategies: [emailPassword], ...(connections ? { connections } : {}) });

const subscribers = new Map<Subscriber, PassflowEvent[] | undefined>();
const navigate = vi.fn();
const passflow = {
  signIn: vi.fn(),
  passkeyAuthenticate: vi.fn(),
  passwordlessSignIn: vi.fn(),
  isTwoFactorVerificationRequired: vi.fn(() => false),
  enterpriseResolve: vi.fn(),
  enterpriseStart: vi.fn(),
  createEnterpriseAuthUrl: vi.fn(),
  federatedAuthWithRedirect: vi.fn(),
  federatedAuthWithPopup: vi.fn(),
  subscribe: vi.fn((subscriber: Subscriber, events?: PassflowEvent[]) => {
    subscribers.set(subscriber, events);
  }),
  unsubscribe: vi.fn((subscriber: Subscriber) => {
    subscribers.delete(subscriber);
  }),
};

const emitError = (payload: unknown) =>
  act(() => {
    for (const [subscriber, events] of [...subscribers]) {
      if (!events || events.includes(PassflowEvent.Error)) subscriber.onAuthChange(PassflowEvent.Error, payload);
    }
  });

vi.mock('@/hooks/use-passflow', () => ({ usePassflow: () => passflow }));
vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  usePassflow: () => passflow,
  useNavigation: () => ({ navigate }),
  useSignInEnding: () => ({ ending: 'none', retry: vi.fn(), finishSignIn: vi.fn() }),
  useAppSettings: () => ({
    appSettings: appSettings(),
    scopes: ['id'],
    createTenantForNewUser: false,
    passwordPolicy: null,
    currentStyles: null,
    isError: false,
    error: null,
    loginAppTheme: null,
  }),
}));

import { SignInForm } from '..';

const ssoEntryLabel = 'Sign In with SSO';
const email = 'ada@acme.example';
const okta = { connection_id: 'okta-1', display_name: 'Acme Okta', protocol: 'oidc' as const };
const entra = { connection_id: 'entra-2', display_name: 'Acme Entra ID', protocol: 'saml' as const };
const oneConnection: Connection[] = [{ id: 'okta-1', name: 'Acme Okta', provider: 'oidc' }];

const serverError = (id: string) => new PassflowError({ id, message: 'Server text', status: 400, location: '', time: '' });

const renderForm = () =>
  render(
    <PassflowContext.Provider
      value={{
        state: { ...initialState, appSettings: appSettings() as never, scopes: ['id'] },
        dispatch: vi.fn(),
        passflow: passflow as never,
      }}
    >
      <SignInForm />
    </PassflowContext.Provider>,
  );

const ssoEntry = () => screen.queryByRole('button', { name: ssoEntryLabel });
const emailField = () => screen.findByRole('textbox', { name: enterpriseEmailLabel });

const openSso = async () => {
  await userEvent.click(screen.getByRole('button', { name: ssoEntryLabel }));
  return emailField();
};

const submitEmail = async (address = email) => {
  const field = await emailField();
  await userEvent.clear(field);
  await userEvent.type(field, address);
  await userEvent.click(screen.getByRole('button', { name: enterpriseContinueLabel }));
};

const openAndSubmit = async () => {
  await openSso();
  await submitEmail();
};

const startedProviders = () =>
  passflow.federatedAuthWithRedirect.mock.calls.map(([payload]) => (payload as { provider: string }).provider);

beforeEach(() => {
  vi.clearAllMocks();
  subscribers.clear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  window.history.replaceState(null, '', '/signin?appid=app-1');
  connections = oneConnection;
});

afterEach(() => {
  // Forbidden: the GET start form and the direct enterprise start.
  expect(passflow.createEnterpriseAuthUrl).not.toHaveBeenCalled();
  expect(passflow.enterpriseStart).not.toHaveBeenCalled();
  window.history.replaceState(null, '', '/');
});

describe('SignInForm SSO entry (REQ-7)', () => {
  it('hides the entry when the app settings carry no connections', () => {
    connections = undefined;
    renderForm();

    expect(screen.getByRole('button', { name: 'Sign In' })).toBeTruthy();
    expect(ssoEntry()).toBeNull();
  });

  it('hides the entry when the connections array is empty', () => {
    connections = [];
    renderForm();

    expect(screen.getByRole('button', { name: 'Sign In' })).toBeTruthy();
    expect(ssoEntry()).toBeNull();
  });

  it('shows the entry when the app has one connection', () => {
    renderForm();

    expect(ssoEntry()).not.toBeNull();
  });

  it('resolves nothing before the user asks for SSO', () => {
    renderForm();

    expect(passflow.enterpriseResolve).not.toHaveBeenCalled();
  });
});

describe('SignInForm SSO email step (REQ-2, REQ-3)', () => {
  it('opens an empty email step with its title, subtitle and both actions', async () => {
    renderForm();

    const field = await openSso();

    expect(field).toHaveValue('');
    expect(screen.getByRole('heading', { name: enterpriseEmailStepTitle })).toBeTruthy();
    expect(screen.getByText(enterpriseEmailStepSubtitle)).toBeTruthy();
    expect(screen.getByRole('button', { name: enterpriseContinueLabel })).toBeTruthy();
    expect(screen.getByRole('button', { name: twoFactorBackToSignInLabel })).toBeTruthy();
    expect(passflow.enterpriseResolve).not.toHaveBeenCalled();
  });

  it('returns to the sign-in form from the email step', async () => {
    const { container } = renderForm();
    await openSso();

    await userEvent.click(screen.getByRole('button', { name: twoFactorBackToSignInLabel }));

    await waitFor(() => expect(ssoEntry()).not.toBeNull());
    expect(container.querySelector('input#password')).not.toBeNull();
  });

  it('resolves the typed email', async () => {
    passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
    renderForm();

    await openAndSubmit();

    await waitFor(() => expect(passflow.enterpriseResolve).toHaveBeenCalledTimes(1));
    expect(passflow.enterpriseResolve).toHaveBeenCalledWith(email);
  });
});

describe('SignInForm SSO with one connection (REQ-4)', () => {
  it('starts conn_<connection_id> through the federated redirect, with no picker', async () => {
    passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
    renderForm();

    await openAndSubmit();

    await waitFor(() => expect(passflow.federatedAuthWithRedirect).toHaveBeenCalledTimes(1));
    expect(startedProviders()).toEqual(['conn_okta-1']);
    expect(screen.queryByRole('heading', { name: enterprisePickerTitle })).toBeNull();
  });

  it('shows the message when core reports that the start could not be made', async () => {
    passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta] });
    renderForm();
    await openAndSubmit();
    await waitFor(() => expect(passflow.federatedAuthWithRedirect).toHaveBeenCalledTimes(1));

    emitError({
      message: 'Server text',
      operation: 'federated.redirect',
      code: ENTERPRISE_START_INPUT_ERROR_ID,
      originalError: serverError(ENTERPRISE_START_INPUT_ERROR_ID),
    });

    expect(await screen.findByText(enterpriseStartInputMessage)).toBeTruthy();
    expect(await emailField()).toBeTruthy();
  });
});

describe('SignInForm SSO with two connections (REQ-5)', () => {
  beforeEach(() => {
    passflow.enterpriseResolve.mockResolvedValue({ available: true, connections: [okta, entra] });
  });

  it('shows a picker with both display names and starts nothing yet', async () => {
    renderForm();

    await openAndSubmit();

    expect(await screen.findByRole('heading', { name: enterprisePickerTitle })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Acme Okta' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Acme Entra ID' })).toBeTruthy();
    expect(passflow.federatedAuthWithRedirect).not.toHaveBeenCalled();
  });

  it('starts conn_<connection_id> of the chosen connection', async () => {
    renderForm();
    await openAndSubmit();

    await userEvent.click(await screen.findByRole('button', { name: 'Acme Entra ID' }));

    await waitFor(() => expect(passflow.federatedAuthWithRedirect).toHaveBeenCalledTimes(1));
    expect(startedProviders()).toEqual(['conn_entra-2']);
  });

  it('returns to the email step through "Use a different email"', async () => {
    renderForm();
    await openAndSubmit();
    await screen.findByRole('heading', { name: enterprisePickerTitle });

    await userEvent.click(screen.getByRole('button', { name: enterpriseUseDifferentEmailLabel }));

    expect(await emailField()).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Acme Okta' })).toBeNull();
    expect(passflow.federatedAuthWithRedirect).not.toHaveBeenCalled();
  });
});

describe('SignInForm SSO not available (REQ-6)', () => {
  it.each([
    ['available: false', { available: false, connections: [] }],
    ['available: false with a connection', { available: false, connections: [okta] }],
    ['an empty list', { available: true, connections: [] }],
  ])('shows the message for %s and starts nothing', async (_name, answer) => {
    passflow.enterpriseResolve.mockResolvedValue(answer);
    renderForm();

    await openAndSubmit();

    expect(await screen.findByText(enterpriseNotAvailableMessage)).toBeTruthy();
    expect(passflow.federatedAuthWithRedirect).not.toHaveBeenCalled();
    expect(passflow.federatedAuthWithPopup).not.toHaveBeenCalled();
  });

  it('returns to the email step through "Use a different email"', async () => {
    passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [] });
    renderForm();
    await openAndSubmit();
    await screen.findByText(enterpriseNotAvailableMessage);

    await userEvent.click(screen.getByRole('button', { name: enterpriseUseDifferentEmailLabel }));

    expect(await emailField()).toBeTruthy();
    expect(screen.queryByText(enterpriseNotAvailableMessage)).toBeNull();
  });

  it('returns to the sign-in form through "Back to sign in"', async () => {
    passflow.enterpriseResolve.mockResolvedValue({ available: false, connections: [] });
    const { container } = renderForm();
    await openAndSubmit();
    await screen.findByText(enterpriseNotAvailableMessage);

    await userEvent.click(screen.getByRole('button', { name: twoFactorBackToSignInLabel }));

    await waitFor(() => expect(ssoEntry()).not.toBeNull());
    expect(container.querySelector('input#password')).not.toBeNull();
    expect(screen.queryByText(enterpriseNotAvailableMessage)).toBeNull();
  });
});

describe('SignInForm SSO typed errors (REQ-8)', () => {
  it.each([
    ['ENTERPRISE_EMAIL_INVALID_ERROR_ID', ENTERPRISE_EMAIL_INVALID_ERROR_ID, enterpriseEmailInvalidMessage],
    ['ENTERPRISE_NO_CONNECTION_ERROR_ID', ENTERPRISE_NO_CONNECTION_ERROR_ID, enterpriseNotAvailableMessage],
    [
      'ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID',
      ENTERPRISE_CONNECTION_AMBIGUOUS_ERROR_ID,
      enterpriseConnectionAmbiguousMessage,
    ],
    ['ENTERPRISE_START_INPUT_ERROR_ID', ENTERPRISE_START_INPUT_ERROR_ID, enterpriseStartInputMessage],
  ])('shows the message of %s in the email step', async (_name, id, message) => {
    passflow.enterpriseResolve.mockRejectedValue(serverError(id));
    renderForm();

    await openAndSubmit();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText('Server text')).toBeNull();
    expect(await emailField()).toBeTruthy();
    expect(passflow.federatedAuthWithRedirect).not.toHaveBeenCalled();
  });
});
