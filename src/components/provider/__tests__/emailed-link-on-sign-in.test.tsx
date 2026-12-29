import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appId, authTokens } from './support/federated-harness';
import {
  address,
  allInApp,
  follow,
  form,
  openPage,
  origin,
  type Page,
  request,
  storeSession,
  wait,
} from './support/server-screens';

// An emailed sign-in link that opens the address of the sign-in goes on to the step that takes its code.

const link = `?app_id=${appId}&challenge_id=link-1&otp=123456&parent_challenge_id=parent-1`;
const approval = `${link}&flow=approval`;
const complete = '/auth/passwordless/complete';
const info = '/auth/passwordless/approval/info';
let page: Page;
type Options = NonNullable<Parameters<typeof openPage>[1]>;
const open = async (path: string, { before, ...options }: Options = {}) => {
  page = await openPage(path, {
    screens: allInApp,
    ...options,
    before: (network, sdk) => {
      before?.(network, sdk);
      // Held back, so the step stays on the screen.
      for (const step of [complete, info]) network.endpoints.set(step, new Promise(() => undefined));
    },
  });
};
const sent = (path: string) => page.network.requests.filter((request) => request.path === path).map(({ body }) => body);
const ownFlow: Options = {
  props: () => ({ signInRequired: false }),
  children: ({ PassflowFlow }) => <PassflowFlow pathPrefix='/auth' redirectUrl='/' />,
};

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => page.network.restore());

const places: Array<[string, string, Options]> = [
  ['in the provider', '', {}],
  ['in an app at a path', '/app', { screens: { ...allInApp, base_url: `${origin}/app` } }],
  ['in a flow the app mounts itself', '/auth', ownFlow],
  ['in a flow the app mounts itself, with an older server', '/auth', { ...ownFlow, screens: undefined }],
];
const people: Array<[string, Options]> = [
  ['signed out', {}],
  ['signed in', { before: storeSession }],
];

describe.each(places)('%s', (_, prefix, options) => {
  describe.each(people)('%s', (_person, session) => {
    it('the code is taken, with the same query and no page load', async () => {
      await open(`${prefix}/signin${link}`, { ...options, ...session });
      await waitFor(() => expect(address()).toBe(`${prefix}/verify-challenge-otp${link}`));
      await waitFor(() => expect(sent(complete)).toHaveLength(1));
      await wait();
      expect(sent(complete)).toHaveLength(1);
      expect(page.network.forwards).toEqual([]);
      expect(sent(complete)[0]).toMatchObject({ challenge_id: 'link-1', otp: '123456' });
    });

    it('with flow=approval the user is asked first', async () => {
      await open(`${prefix}/signin${approval}`, { ...options, ...session });
      await waitFor(() => expect(address()).toBe(`${prefix}/verify-challenge-otp${approval}`));
      await waitFor(() => expect(sent(info)).not.toEqual([]));
      await wait();
      expect(page.network.forwards).toEqual([]);
      expect(sent(info)[0]).toMatchObject({ challenge_id: 'link-1' });
      expect(sent(complete)).toEqual([]);
    });
  });
});

it('without a request, as an older server writes it, the code is taken too', async () => {
  const older = `?app_id=${appId}&challenge_id=link-1&otp=123456`;
  await open(`/signin${older}`);
  await waitFor(() => expect(address()).toBe(`/verify-challenge-otp${older}`));
  await waitFor(() => expect(sent(complete)).toHaveLength(1));
  expect(page.network.forwards).toEqual([]);
});

it('a code that is accepted ends as it does at the step itself', async () => {
  const older = `?app_id=${appId}&challenge_id=link-1&otp=123456`;
  let accept: ((reply: { data: unknown }) => void) | undefined;
  page = await openPage(`/signin${older}`, {
    screens: allInApp,
    settings: { pkce_enabled: false },
    before: (network) => {
      network.endpoints.set(
        complete,
        new Promise((resolve) => {
          accept = resolve;
        }),
      );
    },
  });
  await waitFor(() => expect(sent(complete)).toHaveLength(1));
  accept?.({ data: authTokens() });
  expect(await screen.findByTestId('signed-in')).toBeInTheDocument();
  expect(page.network.forwards).toEqual([]);
});

describe.each(places)('%s, a code and a challenge with no app_id', (_, prefix, options) => {
  it.each([
    ['alone', ''],
    ['with the rest of an earlier attempt', `&appid=${appId}&flow=approval&token=t&redirect_url=https%3A%2F%2Fx.example%2F`],
  ])('%s show the form and leave the address', async (_rest, more) => {
    const path = `${prefix}/signin?challenge_id=link-1&otp=123456${more}`;
    await open(path, options);
    await form();
    await wait();
    expect(address()).toBe(path);
    expect(page.network.forwards).toEqual([]);
    expect([...sent(complete), ...sent(info)]).toEqual([]);
  });
});

it('a link with no code stays at the form', async () => {
  await open('/signin?challenge_id=link-1');
  await form();
  await wait();
  expect(address()).toBe('/signin?challenge_id=link-1');
});

describe('a flow the app mounts itself', () => {
  it.each(['', request])('makes no trip to the server and keeps its own links (%j)', async (query) => {
    await open(`/auth/signin${query}`, { ...ownFlow, screens: { hosted_login: true } });
    await form();
    expect(page.network.forwards).toEqual([]);
    expect(await follow('Sign Up', page.network)).toBeUndefined();
    await waitFor(() => expect(address()).toBe(`/auth/signup${query}`));
  });
});
