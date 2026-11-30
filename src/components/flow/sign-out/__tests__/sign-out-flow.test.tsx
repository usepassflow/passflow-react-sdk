import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SignOutFlow } from '@/components/flow/sign-out';
import type { LoginScreenProps } from '@/components/ui';

const look = {
  customCss: '.acme {}',
  customLogo: 'https://acme.test/logo.png',
  customLogoAlt: 'Acme logo',
  removeBranding: true,
};
const { loginScreen, signOut } = vi.hoisted(() => ({ loginScreen: vi.fn(() => null), signOut: vi.fn() }));

vi.mock('@/components/ui', () => ({ LoginScreen: loginScreen }));
vi.mock('@/hooks/use-sign-out', () => ({ useSignOut: signOut }));
vi.mock('@/hooks/use-sign-out-look', () => ({ useSignOutLook: () => look }));

describe('SignOutFlow', () => {
  afterEach(() => {
    vi.clearAllMocks();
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
});
