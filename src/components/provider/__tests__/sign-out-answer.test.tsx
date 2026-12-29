import { WebAdapter } from '@passflow/core';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { authTokens, type Network } from './support/federated-harness';
import { allInApp, answerOf, form, openPage, type Page, startsMade, wait } from './support/server-screens';

// When a sign-out leaves the page for the server's sign-out, its answer comes only to a page that is shown again.

type Options = NonNullable<Parameters<typeof openPage>[1]>;
type Children = NonNullable<Options['children']>;
type Sdk = Parameters<Children>[0];
let page: Page;
let auth: ReturnType<Sdk['useAuth']>;
let logout: ReturnType<Sdk['useLogout']>;
const App = ({ sdk }: { sdk: Sdk }) => {
  auth = sdk.useAuth();
  logout = sdk.useLogout();
  const { appSettings } = sdk.useAppSettings();
  return (
    <>
      <p>The app</p>
      {appSettings && <p>Settings read</p>}
      <sdk.LoginButton />
    </>
  );
};
const open = async (path: string, options: Options = {}) => {
  page = await openPage(path, {
    screens: allInApp,
    children: (sdk) => <App sdk={sdk} />,
    ...options,
    before: (network: Network) => network.endpoints.set('/user/logout', { data: { status: 'ok' } }),
  });
};
const fromTheServer = async (options?: Options) => {
  await open('/signin', options);
  await page.reload(`/${answerOf(page.network, (await startsMade(page.network))[0]!)}`);
  await screen.findByText('The app');
};
const fromTheForm = async (options: Options = {}) => {
  await open('/signin?challenge_id=c', { settings: { pkce_enabled: false }, ...options });
  page.network.endpoints.set('/auth/login', { data: authTokens() });
  await form();
  await userEvent.type(screen.getByLabelText('Email'), 'reader@example.test');
  await userEvent.type(screen.getByLabelText('Password'), 'Str0ngPassword!724');
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await screen.findByText('The app');
};
const leftForTheServer = () =>
  waitFor(() => expect(page.network.forwards.map((href) => new URL(href).pathname)).toEqual(['/oidc/end_session']));
const showAgain = () => act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })));
/** From here on the test moves the clock. */
const holdClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
/** Lets everything finish that does not wait for the clock. */
const leftOnHeldClock = async () => {
  for (let turn = 0; turn < 200 && page.network.forwards.length === 0; turn += 1) {
    await act(() => new Promise<void>((resolve) => setImmediate(resolve)));
  }
  expect(page.network.forwards.map((href) => new URL(href).pathname)).toEqual(['/oidc/end_session']);
};
/** Signs out, and notes the answer when it comes. */
const signOut = async (call: () => Promise<unknown>) => {
  const answers: unknown[] = [];
  await act(async () => {
    void call().then((answer) => answers.push(answer));
  });
  return answers;
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  page.network.restore();
});

describe.each<[string, () => Promise<unknown>]>([
  // It says no more than that the sign-out is finished.
  ['useAuth().logout()', () => auth.logout().then(() => 'finished')],
  ['useLogout().fetch()', () => logout.fetch().then((done) => (done ? 'finished' : 'failed'))],
])('%s', (_, call) => {
  it('gives no answer while the page leaves, and the normal one when the page is shown again', async () => {
    await fromTheServer();
    const answers = await signOut(call);
    await leftForTheServer();
    await wait(200);
    expect(answers).toEqual([]);
    await showAgain();
    await waitFor(() => expect(answers).toEqual(['finished']));
  });

  it('gives the normal answer after 10 seconds when the page was told to leave and is still there', async () => {
    await fromTheServer();
    holdClock();
    const answers = await signOut(call);
    await leftOnHeldClock();
    await pass(9_000);
    expect(answers).toEqual([]);
    await pass(2_000);
    expect(answers).toEqual(['finished']);
  });

  it('answers at once when the page stays', async () => {
    await fromTheForm();
    const answers = await signOut(call);
    await waitFor(() => expect(answers).toEqual(['finished']));
    expect(page.network.forwards).toEqual([]);
  });

  it('answers at once in an app with a platform of its own', async () => {
    const platform = new WebAdapter();
    await fromTheForm({ props: () => ({ platform }) });
    const answers = await signOut(call);
    await waitFor(() => expect(answers).toEqual(['finished']));
  });
});

it('LoginButton works again after 10 seconds when the page was told to leave and is still there', async () => {
  await fromTheServer({ props: () => ({ signInRequired: false, screens: {} }) });
  await screen.findByText('Settings read');
  holdClock();
  await act(async () => screen.getByRole('button', { name: 'federated@example.com' }).click());
  await leftOnHeldClock();
  const buttons = () => screen.getAllByRole('button');
  await pass(9_000);
  expect(buttons()).toHaveLength(1);
  expect(buttons()[0]).toBeDisabled();
  await pass(2_000);
  expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  vi.useRealTimers();
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await form()).toBeInTheDocument();
});

it('LoginButton works again when the page is shown again', async () => {
  await fromTheServer({ props: () => ({ signInRequired: false, screens: {} }) });
  await screen.findByText('Settings read');
  await userEvent.click(screen.getByRole('button', { name: 'federated@example.com' }));
  await leftForTheServer();
  await showAgain();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toBeEnabled());
  await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
  expect(await form()).toBeInTheDocument();
  expect(location.pathname).toBe('/signin');
});
