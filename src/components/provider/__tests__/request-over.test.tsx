import { act, cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  appId,
  deferred,
  type HttpReply,
  installLandingEnvironment,
  makeObserved,
  type Network,
  renderLanding,
} from './support/federated-harness';

const parentPath = '/oidc/requests/parent-1';
const exchangePath = '/auth/session/exchange';
const expiredId = 'error.auth.flow.parent.expired';
const notFoundId = 'error.auth.flow.parent.not.found';
const completedId = 'error.auth.flow.parent.completed';
const callback = 'https://rp.example.com/callback?tenant=7&keep=a%20b';
const state = 'original state +/&=?';
const issuer = 'https://auth.example.com/realm?a=1&b=2+3';
const live: HttpReply = { data: { request_id: 'parent-1', redirect_uri: callback, state } };
const signInForm = () => screen.queryByRole('textbox', { name: /email/i });

let network: Network | undefined;
let submitted: HTMLFormElement[] = [];

afterEach(() => {
  for (const form of submitted) form.remove();
  submitted = [];
  network?.restore();
  network = undefined;
});

const over = (id: string | undefined, extra: Record<string, unknown> = {}, status = 400): HttpReply => ({
  status,
  data: { error: 'invalid_request', error_description: 'server text', ...(id ? { id } : {}), ...extra },
});

const refusal = (id: string): HttpReply => ({ status: 400, data: { error: { id, message: 'x', status: 400 } } });

const sent = (active: Network, path: string) => active.requests.filter((request) => request.path === path);

/** Lets every answer and effect still owed run, so that "nothing happened" means something. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

async function openPage(
  parentAnswer: HttpReply | undefined,
  { pathname = '/web/signin', magicLink = false, passkey = false, challenge = '', query = '' } = {},
) {
  const active = installLandingEnvironment({
    pathname,
    search: `?appid=${appId}${parentAnswer ? '&parent_challenge_id=parent-1' : ''}&keep=a%20b%2fc${challenge}${query}`,
  });
  network = active;
  if (parentAnswer) active.endpoints.set(parentPath, parentAnswer);
  active.endpoints.set(exchangePath, { status: 401, data: { error: 'login_required' } });
  vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    submitted.push(this);
  });
  renderLanding({ observed: makeObserved(), flow: true });
  const { settingsData } = active;
  const emailLink = { strategy: { identity: 'email', challenge: 'magic_link', transport: 'email' }, type: 'internal' };
  await active.releaseSettings({
    ...settingsData,
    auth_strategies: [
      ...settingsData.auth_strategies,
      ...(magicLink ? [emailLink] : []),
      ...(passkey ? [{ type: 'passkey', strategy: {} }] : []),
    ],
  });
  return active;
}

async function expectRequestOver(active: Network, message: string, button: string) {
  expect(await screen.findByTestId('oidc-request-over')).toBeVisible();
  await settle();
  expect(screen.getByText('Sign-in not completed')).toBeVisible();
  expect(screen.getByText(message)).toBeVisible();
  expect(screen.queryAllByRole('textbox')).toEqual([]);
  expect(screen.queryByLabelText(/password/i, { selector: 'input' })).not.toBeInTheDocument();
  expect(screen.getAllByRole('button')).toEqual([screen.getByRole('button', { name: button })]);
  expect(sent(active, exchangePath)).toEqual([]);
  expect(active.forwards).toEqual([]);
  expect(submitted).toEqual([]);
}

const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

describe('a page opened with a sign-in request that is over', () => {
  const returnMessage = 'This sign-in request has expired. Go back to the service to sign in.';
  const answer = { redirect_uri: callback, state, issuer };

  it('says so also with prompt=login in the address', async () => {
    const active = await openPage(over(expiredId, answer), { query: '&prompt=login' });
    await expectRequestOver(active, returnMessage, 'Return to the service');
  });

  it.each([
    ['a named app', { app_name: 'Acme Portal' }, 'Return to Acme Portal'],
    ['an app without a name', {}, 'Return to the service'],
    ['an app whose name is only spaces', { app_name: '  ' }, 'Return to the service'],
    ['prompt=none', { oidc_prompt_none: true }, 'Return to the service'],
  ])('returns to %s only on the click', async (_name, extra, button) => {
    const active = await openPage(over(expiredId, { ...answer, ...extra }));
    await expectRequestOver(active, returnMessage, button);

    await press(button);

    expect(active.forwards).toHaveLength(1);
    const destination = new URL(active.forwards[0]!);
    expect(destination.origin + destination.pathname).toBe('https://rp.example.com/callback');
    expect(Object.fromEntries(destination.searchParams)).toEqual({
      tenant: '7',
      keep: 'a b',
      error: 'login_required',
      error_description: expect.any(String),
      state,
      iss: issuer,
    });
    expect(submitted).toEqual([]);
  });

  it('posts the answer on the click for response_mode form_post', async () => {
    const active = await openPage(over(expiredId, { ...answer, response_mode: 'form_post' }));
    await expectRequestOver(active, returnMessage, 'Return to the service');

    await press('Return to the service');

    expect(submitted).toHaveLength(1);
    const form = submitted[0]!;
    expect(form.method.toUpperCase()).toBe('POST');
    expect(form.action).toBe(callback);
    expect(form).not.toBeVisible();
    const inputs = Array.from(form.querySelectorAll('input'));
    expect(inputs.map((input) => [input.type, input.name, input.value]).sort()).toEqual([
      ['hidden', 'error', 'login_required'],
      ['hidden', 'error_description', expect.any(String)],
      ['hidden', 'iss', issuer],
      ['hidden', 'state', state],
    ]);
    expect(active.forwards).toEqual([]);
  });

  it.each(['query', 'form_post'])('answers the app once on a double click, by %s', async (mode) => {
    const active = await openPage(over(expiredId, { ...answer, response_mode: mode }));
    const button = await screen.findByRole('button', { name: 'Return to the service' });

    await userEvent.dblClick(button);

    expect([...active.forwards, ...submitted]).toHaveLength(1);
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent('Return to the service');
  });

  it.each([
    ['Return to the service', answer],
    ['Start again', {}],
  ])('enables "%s" again when the browser restores the page as it was left', async (name, extra) => {
    const active = await openPage(over(expiredId, extra));
    const button = await screen.findByRole('button', { name });
    const show = (persisted: boolean) => act(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted })));
    await userEvent.click(button);
    expect(button).toBeDisabled();

    show(false);
    expect(button).toBeDisabled();

    show(true);
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(active.forwards).toHaveLength(2);
    expect(active.forwards[1]).toBe(active.forwards[0]);
  });

  it("keeps the button for an app's own scheme, which leaves this page open", async () => {
    const active = await openPage(over(expiredId, { ...answer, redirect_uri: 'com.example.app://callback' }));

    await userEvent.click(await screen.findByRole('button', { name: 'Return to the service' }));
    expect(active.forwards).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Return to the service' })).toBeEnabled();

    await press('Return to the service');
    expect(active.forwards).toHaveLength(2);
  });

  it.each([
    ['expired', over(expiredId), 'This sign-in request has expired.'],
    ['unknown', over(notFoundId, {}, 404), "We couldn't find this sign-in request."],
    ['completed', over(completedId), 'This sign-in request was already completed.'],
    [
      'expired with a script address',
      over(expiredId, { ...answer, redirect_uri: 'javascript:alert(1)' }),
      'This sign-in request has expired.',
    ],
  ])('starts again without the request when it is %s and has no return address', async (_name, reply, lead) => {
    const active = await openPage(reply);
    await expectRequestOver(active, `${lead} Start again, or go back to the service and sign in there.`, 'Start again');

    await press('Start again');

    expect(active.forwards.map((url) => new URL(url, window.location.origin).href)).toEqual([
      `${window.location.origin}/web/signin?appid=${appId}&keep=a%20b%2fc`,
    ]);
    expect(submitted).toEqual([]);
  });

  it.each([
    ['400 without an id', over(undefined)],
    ['404 without an id', over(undefined, {}, 404)],
    ['404 with an unknown id', over('error.something.else', {}, 404)],
  ])('still tries the exchange and shows the form after %s', async (_name, reply) => {
    const active = await openPage(reply);
    await waitFor(() => expect(signInForm()).toBeVisible());
    await settle();
    expect(sent(active, exchangePath)).toHaveLength(1);
    expect(screen.queryByTestId('oidc-request-over')).not.toBeInTheDocument();
    expect(active.forwards).toEqual([]);
  });
});

describe('a request that ends while its form is open', () => {
  const forms = [
    { form: 'sign-in', pathname: '/web/signin', path: '/auth/login', button: /^sign in$/i },
    { form: 'sign-up', pathname: '/web/signup', path: '/auth/register', button: /^sign up$/i },
  ];

  async function submitRefused(
    { pathname, path, button }: (typeof forms)[number],
    parentAnswer: HttpReply | Promise<HttpReply>,
    { opened = live, challenge = '' } = {},
  ) {
    const active = await openPage(opened, { pathname, challenge });
    await waitFor(() => expect(signInForm()).toBeVisible());
    active.endpoints.set(parentPath, parentAnswer);
    active.endpoints.set(path, refusal(expiredId));
    const user = userEvent.setup();
    await user.type(signInForm()!, 'hosted@example.com');
    await user.type(screen.getByLabelText(/password/i, { selector: 'input' }), 'Test-passw0rd!');
    await user.click(screen.getByRole('button', { name: button }));
    await waitFor(() => expect(sent(active, path)).toHaveLength(1));
    return active;
  }

  it.each(forms)('reloads the page once after a refused $form', async (form) => {
    const active = await submitRefused(form, over(expiredId));
    await waitFor(() => expect(active.reloads).toBe(1));
    await settle();
    expect(active.reloads).toBe(1);
    expect(active.forwards).toEqual([]);
  });

  it.each(forms)('keeps the $form alert when the server does not name the request as over', async (form) => {
    const active = await submitRefused(form, over(undefined));
    expect(await screen.findByRole('alert')).toHaveTextContent('This sign-in request has expired. Start again.');
    await settle();
    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Start again' })).toBeVisible();
    expect(active.reloads).toBe(0);
  });

  async function refusePasskey(parentAnswer: HttpReply) {
    const active = await openPage(live, { passkey: true });
    const bytes = (value: number) => Uint8Array.of(value).buffer;
    const get = vi.fn(async () => ({
      id: 'AQ',
      rawId: bytes(1),
      type: 'public-key',
      authenticatorAttachment: 'platform',
      response: { authenticatorData: bytes(2), clientDataJSON: bytes(3), signature: bytes(4), userHandle: bytes(5) },
      getClientExtensionResults: () => ({}),
    }));
    vi.stubGlobal('PublicKeyCredential', class {});
    vi.stubGlobal('navigator', Object.create(navigator, { credentials: { value: { get } } }));
    active.endpoints.set('/auth/passkey/authenticate/start', {
      data: { challenge_id: 'ceremony-1', publicKey: { challenge: 'AQID', rpId: 'localhost' } },
    });
    active.endpoints.set('/auth/passkey/authenticate/complete', refusal(expiredId));
    await waitFor(() => expect(signInForm()).toBeVisible());
    active.endpoints.set(parentPath, parentAnswer);
    await press('Sign In with a Passkey');
    await waitFor(() => expect(sent(active, '/auth/passkey/authenticate/complete')).toHaveLength(1));
    expect(get).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(sent(active, parentPath)).toHaveLength(2));
    return active;
  }

  it('reloads the page once after a refused passkey sign-in', async () => {
    const active = await refusePasskey(over(expiredId));
    await waitFor(() => expect(active.reloads).toBe(1));
    await settle();
    expect(active.reloads).toBe(1);
    expect(active.forwards).toEqual([]);
  });

  it('keeps the alert of a refused passkey sign-in when the server does not name the request as over', async () => {
    const active = await refusePasskey(over(undefined));
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('This sign-in request has expired. Start again.');
    expect(screen.getByRole('button', { name: 'Start again' })).toBeVisible();
    expect(active.reloads).toBe(0);
  });

  it.each([
    { name: 'the form is gone', change: cleanup },
    {
      name: 'the address names another request',
      change: () => window.history.replaceState(null, '', `/web/signin?appid=${appId}&parent_challenge_id=parent-2`),
    },
  ])('does not reload when $name before the answer', async ({ change }) => {
    const read = deferred<HttpReply>();
    const active = await submitRefused(forms[0]!, read.promise);
    await waitFor(() => expect(sent(active, parentPath)).toHaveLength(2));

    change();
    read.resolve(over(expiredId));

    await settle();
    expect(active.reloads).toBe(0);
  });

  it('keeps the alert of a form with a challenge in its address: a reload would show the same form', async () => {
    const active = await submitRefused(forms[0]!, over(expiredId), {
      opened: over(expiredId),
      challenge: '&challenge_id=link-1',
    });
    await waitFor(() => expect(sent(active, parentPath)).toHaveLength(2));
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('This sign-in request has expired. Start again.');
    expect(active.reloads).toBe(0);
  });
});

describe('"Start again" in a waiting tab whose link expired', () => {
  it.each([
    { name: 'reloads once when the request is over', opened: live, later: over(expiredId), reloads: 1 },
    { name: 'does not reload when the request is alive', opened: live, later: live, reloads: 0 },
    { name: 'does not reload without a request', opened: undefined, later: undefined, reloads: 0 },
  ])('goes to the form and $name', async ({ opened, later, reloads }) => {
    const active = await openPage(opened, { magicLink: true });
    active.endpoints.set('/auth/passwordless/start', {
      data: { challenge_id: 'link-1', expires_at: '2099-11-04T17:12:00Z', match_code: '4821' },
    });
    active.endpoints.set('/auth/passwordless/status', { data: { status: 'expired' } });
    await waitFor(() => expect(signInForm()).toBeVisible());
    await userEvent.type(signInForm()!, 'hosted@example.com');
    await press(/with email link$/i);
    expect(await screen.findByText('This link expired. Start again.')).toBeVisible();
    if (later) active.endpoints.set(parentPath, later);

    await press('Start again');

    await waitFor(() => expect(signInForm()).toBeVisible());
    expect(window.location.pathname).toBe('/web/signin');
    await waitFor(() => expect(active.reloads).toBe(reloads));
    await settle();
    expect(active.reloads).toBe(reloads);
    expect(active.forwards).toEqual([]);
  });
});
