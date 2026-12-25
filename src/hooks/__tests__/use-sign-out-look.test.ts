import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSignOutLook } from '@/hooks/use-sign-out-look';

const lightStyle = {
  primary_color: '#111111',
  background_color: '#eeeeee',
  logo_url: 'https://acme.test/light.png',
  custom_css: '.light {}',
};
const darkStyle = {
  primary_color: '#dddddd',
  background_color: '#222222',
  logo_url: 'https://acme.test/dark.png',
  custom_css: '.dark {}',
};

const theme = (overrides: Record<string, unknown> = {}) => ({
  application_name: 'Acme Notes',
  color_scheme: 'light',
  remove_passflow_logo: true,
  light_style: lightStyle,
  dark_style: darkStyle,
  ...overrides,
});

const lightLook = {
  customCss: '.light {}',
  customLogo: 'https://acme.test/light.png',
  customLogoAlt: 'Acme Notes logo',
  removeBranding: true,
};
const darkLook = { ...lightLook, customCss: '.dark {}', customLogo: 'https://acme.test/dark.png' };

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const cssVariable = (name: string) => document.documentElement.style.getPropertyValue(name);

/** Lets everything already answered reach the hook. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('useSignOutLook', () => {
  const fetchMock = vi.fn();
  const originalMatchMedia = window.matchMedia;

  const openAt = (search: string) => window.history.replaceState(null, '', `/web/signout${search}`);

  const prefersDark = (dark: boolean) => {
    window.matchMedia = ((query: string) => ({
      matches: query.includes('dark') === dark,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  };

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    openAt('?app_id=url-app&client_id=third-party');
    prefersDark(false);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    window.matchMedia = originalMatchMedia;
    openAt('');
    document.documentElement.removeAttribute('style');
  });

  it('reads the settings of the given app once, whatever the URL says', async () => {
    fetchMock.mockResolvedValue(reply({ login_app_theme: theme() }));
    const { result, rerender } = renderHook(() => useSignOutLook('login-app'));

    expect(result.current).toEqual({});
    await waitFor(() => expect(result.current).toEqual(lightLook));
    rerender();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    const headers = new Headers(init?.headers);
    expect(String(url)).toBe('/app/settings');
    expect((init?.method ?? 'GET').toUpperCase()).toBe('GET');
    expect(headers.get('X-Passflow-ClientID')).toBe('login-app');
    expect(headers.get('Accept')).toBe('application/json');
  });

  it.each([
    ['dark, on a light system', 'dark', false, darkLook, darkStyle],
    ['light, on a dark system', 'light', true, lightLook, lightStyle],
    ['system, on a dark system', 'system', true, darkLook, darkStyle],
    ['system, on a light system', 'system', false, lightLook, lightStyle],
    ['unset, on a dark system', undefined, true, darkLook, darkStyle],
    ['unset, on a light system', undefined, false, lightLook, lightStyle],
  ])('a color scheme that is %s picks the style and puts its colours on <html>', async (_name, scheme, dark, look, style) => {
    prefersDark(dark);
    fetchMock.mockResolvedValue(reply({ login_app_theme: theme({ color_scheme: scheme }) }));
    const { result } = renderHook(() => useSignOutLook('login-app'));

    await waitFor(() => expect(result.current).toEqual(look));
    expect(cssVariable('--passflow-primary-color')).toBe(style.primary_color);
    expect(cssVariable('--passflow-background-color')).toBe(style.background_color);
    // The kit's buttons follow this one.
    expect(cssVariable('--passflow-color-scheme')).toBe(style === darkStyle ? 'dark' : 'light');
  });

  it('names the logo without an application name and keeps the branding when the theme does', async () => {
    fetchMock.mockResolvedValue(
      reply({ login_app_theme: theme({ application_name: undefined, remove_passflow_logo: false }) }),
    );
    const { result } = renderHook(() => useSignOutLook('login-app'));

    await waitFor(() => expect(result.current.customLogoAlt).toBe('Application logo'));
    expect(result.current.removeBranding).toBe(false);
  });

  it.each([undefined, ''])('reads nothing and has no look for the app id %j', async (appId) => {
    const { result } = renderHook(() => useSignOutLook(appId));
    await settle();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.current).toEqual({});
  });

  it('reads the look when the app id becomes known', async () => {
    fetchMock.mockResolvedValue(reply({ login_app_theme: theme() }));
    const { result, rerender } = renderHook(({ appId }) => useSignOutLook(appId), {
      initialProps: { appId: undefined as string | undefined },
    });
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();

    rerender({ appId: 'login-app' });

    await waitFor(() => expect(result.current).toEqual(lightLook));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined];
    expect(new Headers(init?.headers).get('X-Passflow-ClientID')).toBe('login-app');
  });

  describe('when the app id changes', () => {
    const otherStyle = { primary_color: '#333333', logo_url: 'https://other.test/logo.png' };
    const otherTheme = theme({ application_name: 'Other', remove_passflow_logo: false, light_style: otherStyle });
    const otherLook = {
      customCss: undefined,
      customLogo: 'https://other.test/logo.png',
      customLogoAlt: 'Other logo',
      removeBranding: false,
    };

    const answerBy = (answers: Record<string, () => Promise<Response>>) =>
      fetchMock.mockImplementation((_url: string, init: RequestInit) =>
        answers[new Headers(init.headers).get('X-Passflow-ClientID') ?? '']?.(),
      );

    const renderFor = (appId: string | undefined) =>
      renderHook((props: { appId: string | undefined }) => useSignOutLook(props.appId), { initialProps: { appId } });

    it.each<[string, string | undefined, () => Promise<Response>]>([
      ['no app', '', async () => reply({})],
      ['an unknown app', undefined, async () => reply({})],
      ['an app whose settings answer 500', 'other-app', async () => reply({}, 500)],
      ['an app whose settings cannot be fetched', 'other-app', () => Promise.reject(new TypeError('Failed to fetch'))],
    ])('to %s, the look and its variables on <html> are gone', async (_name, next, answer) => {
      answerBy({ 'login-app': async () => reply({ login_app_theme: theme() }), 'other-app': answer });
      const { result, rerender } = renderFor('login-app');
      await waitFor(() => expect(result.current).toEqual(lightLook));
      expect(cssVariable('--passflow-background-color')).toBe('#eeeeee');

      rerender({ appId: next });
      await waitFor(() => expect(result.current).toEqual({}));
      await settle();

      expect(result.current).toEqual({});
      expect(cssVariable('--passflow-primary-color')).toBe('');
      expect(cssVariable('--passflow-background-color')).toBe('');
    });

    it('to another app, its look replaces the first one, variables it does not set included', async () => {
      answerBy({
        'login-app': async () => reply({ login_app_theme: theme() }),
        'other-app': async () => reply({ login_app_theme: otherTheme }),
      });
      const { result, rerender } = renderFor('login-app');
      await waitFor(() => expect(result.current).toEqual(lightLook));

      rerender({ appId: 'other-app' });

      await waitFor(() => expect(result.current).toEqual(otherLook));
      expect(cssVariable('--passflow-primary-color')).toBe('#333333');
      expect(cssVariable('--passflow-background-color')).toBe('');
    });

    it.each([
      ['another app', 'other-app', otherLook, '#333333'],
      ['no app', '', {}, ''],
    ])('to %s, a late answer for the first app changes nothing', async (_name, next, look, primary) => {
      let answerFirst: (response: Response) => void = () => undefined;
      answerBy({
        'login-app': () => new Promise<Response>((resolve) => (answerFirst = resolve)),
        'other-app': async () => reply({ login_app_theme: otherTheme }),
      });
      const { result, rerender } = renderFor('login-app');
      rerender({ appId: next });
      await waitFor(() => expect(result.current).toEqual(look));

      answerFirst(reply({ login_app_theme: theme() }));
      await settle();

      expect(result.current).toEqual(look);
      expect(cssVariable('--passflow-primary-color')).toBe(primary);
    });
  });

  it('leaves variables it did not write on <html>', async () => {
    document.documentElement.style.setProperty('--passflow-primary-color', '#abcdef');
    const { unmount } = renderHook(() => useSignOutLook(''));
    await settle();
    unmount();

    expect(cssVariable('--passflow-primary-color')).toBe('#abcdef');
  });

  it.each<[string, () => Promise<Response>]>([
    ['a 500 that carries a theme', async () => reply({ login_app_theme: theme() }, 500)],
    ['a 404', async () => reply({}, 404)],
    ['a network failure', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['unreadable JSON', async () => new Response('<html>')],
    ['a null body', async () => reply(null)],
    ['no theme', async () => reply({ id: 'login-app' })],
    ['a null theme', async () => reply({ login_app_theme: null })],
  ])('has no look after %s, and throws nothing', async (_name, answer) => {
    fetchMock.mockImplementation(answer);
    const { result } = renderHook(() => useSignOutLook('login-app'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    await settle();

    expect(result.current).toEqual({});
    expect(cssVariable('--passflow-primary-color')).toBe('');
  });
});
