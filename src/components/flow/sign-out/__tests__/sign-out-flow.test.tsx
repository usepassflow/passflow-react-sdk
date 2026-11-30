import { render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SignOutFlow } from '@/components/flow/sign-out';
import type { LoginScreenProps } from '@/components/ui';

const look = {
  customCss: '.acme {}',
  customLogo: 'https://acme.test/logo.png',
  customLogoAlt: 'Acme logo',
  removeBranding: true,
};
const { loginScreen, signOut, signOutLook } = vi.hoisted(() => ({
  loginScreen: vi.fn(() => null),
  signOut: vi.fn(),
  signOutLook: vi.fn(),
}));

vi.mock('@/components/ui', () => ({ LoginScreen: loginScreen }));
vi.mock('@/hooks/use-sign-out', () => ({ useSignOut: signOut }));
vi.mock('@/hooks/use-sign-out-look', () => ({ useSignOutLook: signOutLook }));

describe('SignOutFlow', () => {
  beforeEach(() => {
    signOutLook.mockReturnValue(look);
  });

  afterEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it.each([
    ['loading', 'Sign out'],
    ['info-failed', 'Sign out'],
    ['ready', 'Sign out of Acme Notes?'],
    ['signing-out', 'Sign out of Acme Notes?'],
    ['redirecting', 'Signing you out'],
  ])('gives the %s screen the look and keeps its title', (status, title) => {
    signOut.mockReturnValue({ status, info: { csrf_token: 'csrf-1', app_name: 'Acme Notes' }, error: null });

    render(<SignOutFlow />);

    const [props] = loginScreen.mock.lastCall as unknown as [LoginScreenProps];
    expect(props.chrome).toEqual({ ...look, title });
  });

  it.each([
    ['nothing while the info loads', '?app_id=url-app', 'loading', null, undefined],
    ['nothing when the info failed', '?app_id=url-app', 'info-failed', null, undefined],
    ["the info's app over the URL's", '?app_id=url-app', 'ready', { app_id: 'field-app' }, 'field-app'],
    ["the info's app without one in the URL", '', 'ready', { app_id: 'field-app' }, 'field-app'],
    ["no app when the info says so, over the URL's", '?app_id=url-app', 'ready', { app_id: '' }, ''],
    ["the URL's app when the info has no field", '?app_id=url-app&client_id=third-party', 'ready', {}, 'url-app'],
  ])('asks for the look of %s', (_name, search, status, fields, expected) => {
    window.history.replaceState(null, '', `/web/signout${search}`);
    signOut.mockReturnValue({ status, info: fields && { csrf_token: 'csrf-1', ...fields }, error: null });

    render(<SignOutFlow />);

    expect(signOutLook).toHaveBeenCalled();
    for (const [appId] of signOutLook.mock.calls) expect(appId).toBe(expected);
  });

  it("asks for no app's look without a field in the info or an app in the URL", () => {
    window.history.replaceState(null, '', '/web/signout?client_id=third-party');
    signOut.mockReturnValue({ status: 'ready', info: { csrf_token: 'csrf-1' }, error: null });

    render(<SignOutFlow />);

    expect(signOutLook).toHaveBeenCalled();
    for (const [appId] of signOutLook.mock.calls) expect(appId ?? '').toBe('');
  });
});
