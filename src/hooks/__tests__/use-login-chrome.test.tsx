import type { AppSettings, Passflow } from '@passflow/core';
import { renderHook } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { initialState, PassflowContext, type PassflowContextType } from '@/context';
import { appSettingsFixture } from '../../../tests/unit/support/passflow-fixtures';
import { useLoginChrome } from '../use-login-chrome';

const lightLogo = 'https://cdn.example.com/acme-light.svg';
const darkLogo = 'https://cdn.example.com/acme-dark.svg';
const lightCss = '#passflow-wrapper { text-indent: 3px; }';
const darkCss = '#passflow-wrapper { text-indent: 5px; }';

type Theme = Partial<Omit<AppSettings['login_app_theme'], 'light_style' | 'dark_style'>>;
const settings = (theme: Theme = {}): AppSettings =>
  ({
    ...appSettingsFixture,
    login_app_theme: {
      ...appSettingsFixture.login_app_theme,
      application_name: 'Acme Notes',
      remove_passflow_logo: true,
      color_scheme: 'light',
      light_style: { ...appSettingsFixture.login_app_theme.light_style, logo_url: lightLogo, custom_css: lightCss },
      dark_style: { ...appSettingsFixture.login_app_theme.dark_style, logo_url: darkLogo, custom_css: darkCss },
      ...theme,
    },
  }) as unknown as AppSettings;

/** A provider value built by hand: the hook only reads it, so nothing behind it has to work. */
const within = (appSettings: AppSettings | null) => {
  const dispatch = vi.fn();
  const passflow = new Proxy(
    {},
    {
      get: (_target, key) => {
        throw new Error(`the passive hook must not use the client (read "${String(key)}")`);
      },
    },
  ) as Passflow;
  const value: PassflowContextType = { state: { ...initialState, appSettings }, dispatch, passflow };
  const wrapper = ({ children }: PropsWithChildren) => (
    <PassflowContext.Provider value={value}>{children}</PassflowContext.Provider>
  );
  return { wrapper, dispatch };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('useLoginChrome', () => {
  it('maps loaded settings to the logo, its alt text, the custom CSS and the branding switch', () => {
    const { wrapper } = within(settings());

    const { result } = renderHook(() => useLoginChrome(), { wrapper });

    expect(result.current).toEqual({
      customCss: lightCss,
      customLogo: lightLogo,
      customLogoAlt: 'Acme Notes logo',
      removeBranding: true,
    });
  });

  it('reads the dark style when the app fixes the dark colour scheme', () => {
    const { wrapper } = within(settings({ color_scheme: 'dark' }));

    const { result } = renderHook(() => useLoginChrome(), { wrapper });

    expect(result.current).toMatchObject({ customCss: darkCss, customLogo: darkLogo, removeBranding: true });
  });

  it('keeps the Passflow mark when the app did not turn it off', () => {
    const { wrapper } = within(settings({ remove_passflow_logo: false }));

    const { result } = renderHook(() => useLoginChrome(), { wrapper });

    expect(result.current.removeBranding).toBeFalsy();
    expect(result.current.customLogo).toBe(lightLogo);
  });

  it('names the logo of an app without an application name', () => {
    const { wrapper } = within(settings({ application_name: undefined }));

    const { result } = renderHook(() => useLoginChrome(), { wrapper });

    expect(result.current.customLogoAlt).toBe('Service logo');
  });

  it('returns an empty object while no settings are loaded', () => {
    const { wrapper } = within(null);

    const { result } = renderHook(() => useLoginChrome(), { wrapper });

    expect(result.current).toEqual({});
  });

  it('returns an empty object, and does not throw, with no provider', () => {
    const { result } = renderHook(() => useLoginChrome());

    expect(result.current).toEqual({});
  });

  it('only reads: no request, no dispatch, no theme variable written', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const rootStyleBefore = document.documentElement.getAttribute('style');
    const { wrapper, dispatch } = within(settings());

    const { rerender } = renderHook(() => useLoginChrome(), { wrapper });
    rerender();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('style')).toBe(rootStyleBefore);
  });
});
