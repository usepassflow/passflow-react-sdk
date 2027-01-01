import { describe, expect, it } from 'vitest';
import { serverScreensOf } from '@/utils/server-screens';
import { matchAddress, resolveScreens } from '../resolve-screens';

// Who shows a flow, from the list of the app and the setting of the server.

const Screen = () => null;
const listed = { component: Screen };
const origin = window.location.origin;
const paths = {
  sign_in: '/enter',
  sign_up: '/join',
  forgot_password: '/forgotten',
  reset_password: '/new-password',
  invitation: '/invited',
  push_approval: '/approve',
  recovery: '/get-back',
};
const serverOf = (screens: Record<string, unknown>) => serverScreensOf({ screens });
const full = serverOf({ hosted_login: true, base_url: `${origin}/app`, ...paths });
const hostedOnly = serverOf({ hosted_login: true });
const noPage = serverOf({ hosted_login: false });
const at = (path: string, resolved: ReturnType<typeof resolveScreens>) => matchAddress(path, resolved)?.screen;

const flows = [
  ['signIn', '/enter', '/signin'],
  ['signUp', '/join', '/signup'],
  ['forgotPassword', '/forgotten', '/forgot-password'],
  ['resetPassword', '/new-password', '/password/reset'],
  ['invitation', '/invited', '/invitation'],
  ['accountRecovery', '/get-back', '/recovery'],
] as const;

describe.each(flows)('%s', (flow, path, byDefault) => {
  it.each([full, hostedOnly, noPage])(
    "sent to the hosted page by the app's list is as without a server list (%#)",
    (server) => {
      expect(resolveScreens({ [flow]: 'redirect' }, '', server).flows[flow]).toEqual({ kind: 'redirect', path: byDefault });
    },
  );

  it.each([full, hostedOnly, noPage])('with a component and a route opens at that route (%#)', (server) => {
    const resolved = resolveScreens({ [flow]: { ...listed, route: '/own' } }, '/auth', server);
    expect(resolved.flows[flow]).toEqual({ kind: 'screen', path: '/own', component: Screen });
  });

  it("with a component and no route opens at the server's address", () => {
    const resolved = resolveScreens({ [flow]: listed }, '/auth', full);
    expect(resolved.flows[flow]).toEqual({ kind: 'screen', path: `/app${path}`, component: Screen });
  });

  it.each([hostedOnly, noPage])(
    'with a component, no route and no path on the server opens at the default address (%#)',
    (server) => {
      const resolved = resolveScreens({ [flow]: listed }, '/auth', server);
      expect(resolved.flows[flow]).toEqual({ kind: 'screen', path: `/auth${byDefault}`, component: Screen });
    },
  );

  it('that only the server lists is our screen at its address', () => {
    expect(resolveScreens(undefined, '/auth', full).flows[flow]).toMatchObject({ kind: 'screen', path: `/app${path}` });
  });

  it('that nobody lists is hosted', () => {
    expect(resolveScreens(undefined, '', hostedOnly).flows[flow]).toMatchObject({ kind: 'redirect', path: byDefault });
  });

  it('that nobody lists has no page when the hosted login is off', () => {
    expect(['screen', 'redirect']).not.toContain(resolveScreens(undefined, '', noPage).flows[flow].kind);
  });
});

describe('disabled by the app', () => {
  it.each(flows.slice(1))('%s stays so with a path on the server', (flow, path, byDefault) => {
    const resolved = resolveScreens({ [flow]: 'disabled' }, '', full);
    expect(resolved.flows[flow]).toEqual({ kind: 'disabled' });
    expect(at(`/app${path}`, resolved)).toBeUndefined();
    expect(at(byDefault, resolved)).toBeUndefined();
  });
});

describe('push approvals', () => {
  it('are served at the path of the server', () => {
    expect(at('/app/approve', resolveScreens(undefined, '', full))).toBe('push_approval');
  });

  it.each([hostedOnly, noPage])('without a path are not served (%#)', (server) => {
    expect(at('/push-approval', resolveScreens(undefined, '', server))).toBeUndefined();
  });

  it('listed by the app without a path on the server are at the default address', () => {
    expect(at('/push-approval', resolveScreens({ pushApproval: listed }, '', hostedOnly))).toBe('push_approval');
  });
});

it('an older server changes nothing', () => {
  for (const settings of [{}, { screens: null }, undefined, null]) {
    expect(serverScreensOf(settings)).toBeUndefined();
  }
  expect(resolveScreens({ signIn: listed }, '/auth', undefined)).toEqual(resolveScreens({ signIn: listed }, '/auth'));
});

describe('the next steps of a sign-in', () => {
  const step = '/two-factor-verify';

  it('are under the path of the server when it places the sign-in', () => {
    const resolved = resolveScreens(undefined, undefined, full);
    expect(at(`/app${step}`, resolved)).toBe('two_factor_verify');
    expect(at(step, resolved)).toBeUndefined();
  });

  it('are under pathPrefix when it is given', () => {
    const resolved = resolveScreens(undefined, '/auth', full);
    expect(at(`/auth${step}`, resolved)).toBe('two_factor_verify');
    expect(at(`/app${step}`, resolved)).toBeUndefined();
  });

  describe.each(['sign_up', 'reset_password', 'invitation'] as const)('with only %s in the app', (key) => {
    const server = serverOf({ hosted_login: true, base_url: `${origin}/app`, [key]: paths[key] });

    it.each([step, '/verify-challenge-otp'])('%s is under the path of the server', (next) => {
      expect(at(`/app${next}`, resolveScreens(undefined, undefined, server))).toBeDefined();
      expect(at(next, resolveScreens(undefined, undefined, server))).toBeUndefined();
    });

    it('pathPrefix wins', () => {
      const resolved = resolveScreens(undefined, '/auth', server);
      expect(at(`/auth${step}`, resolved)).toBe('two_factor_verify');
      expect(at(`/app${step}`, resolved)).toBeUndefined();
    });
  });

  it('with only forgot_password in the app, the end of a forgotten password is under the path of the server', () => {
    const server = serverOf({ hosted_login: true, base_url: `${origin}/app`, forgot_password: paths.forgot_password });
    const resolved = resolveScreens(undefined, undefined, server);
    expect(at('/app/forgot-password/success', resolved)).toBeDefined();
    expect(at('/forgot-password/success', resolved)).toBeUndefined();
  });
});

it('with only the recovery in the app, it is under the path of the server and no step of a sign-in is served', () => {
  const server = serverOf({ hosted_login: true, base_url: `${origin}/app`, recovery: paths.recovery });
  const resolved = resolveScreens(undefined, undefined, server);
  expect(at('/app/get-back', resolved)).toBe('account_recovery');
  expect(at('/app/signin', resolved)).toBe('signin');
  expect(at('/app/two-factor-verify', resolved)).toBeUndefined();
});

describe('base_url', () => {
  it.each([
    ['with a path', `${origin}/app`, '/app/enter'],
    ['with a path and a trailing slash', `${origin}/app/`, '/app/enter'],
    ['with only a trailing slash', `${origin}/`, '/enter'],
    ['with nothing after the host', origin, '/enter'],
    ['on another origin keeps its path here', 'https://x.example/app', '/app/enter'],
  ])('%s', (_, base_url, path) => {
    const server = serverOf({ hosted_login: true, base_url, sign_in: '/enter' });
    expect(resolveScreens(undefined, undefined, server).flows.signIn).toMatchObject({ kind: 'screen', path });
  });
});
