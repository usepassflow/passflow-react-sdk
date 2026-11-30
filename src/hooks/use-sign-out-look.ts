import type { AppSettings, LoginWebAppTheme } from '@passflow/core';
import { useEffect, useState } from 'react';
import type { LoginScreenChrome } from '@/components/ui';
import { applyLoginThemeStyles } from '@/utils/login-theme';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';

type SignOutLook = Pick<LoginScreenChrome, 'customCss' | 'customLogo' | 'customLogoAlt' | 'removeBranding'>;

const readTheme = async (appId: string): Promise<LoginWebAppTheme | null> => {
  const res = await fetch('/app/settings', { headers: { Accept: 'application/json', 'X-Passflow-ClientID': appId } });
  if (!res.ok) return null;
  const settings = (await res.json()) as Partial<AppSettings> | null;
  return settings?.login_app_theme ?? null;
};

const isDark = ({ color_scheme }: LoginWebAppTheme): boolean =>
  color_scheme === 'dark' || (color_scheme !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);

/**
 * The look of the app named by `app_id` in this page's query string, for a screen outside PassflowProvider.
 *
 * Writes the theme's variables onto the document root and returns the rest for the screen's chrome. Empty until the
 * theme is read, and for good when there is no `app_id` or the theme cannot be read: that is the default look.
 */
export const useSignOutLook = (): SignOutLook => {
  const [theme, setTheme] = useState<LoginWebAppTheme | null>(null);

  useEffect(() => {
    const appId = new URLSearchParams(window.location.search).get('app_id');
    if (appId) readTheme(appId).then(setTheme, () => undefined);
  }, []);

  const style = theme && (isDark(theme) ? theme.dark_style : theme.light_style);

  useIsomorphicLayoutEffect(() => {
    if (style) applyLoginThemeStyles(document.documentElement, style);
  }, [style]);

  if (!theme) return {};
  return {
    customCss: style?.custom_css,
    customLogo: style?.logo_url,
    customLogoAlt: `${theme.application_name ?? 'Application'} logo`,
    removeBranding: theme.remove_passflow_logo,
  };
};
