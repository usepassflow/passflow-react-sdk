import type { AppSettings, LoginWebAppTheme } from '@passflow/core';
import { useEffect, useRef, useState } from 'react';
import type { LoginScreenChrome } from '@/components/ui';
import { applyLoginThemeStyles } from '@/utils/login-theme';
import { logoAlt } from '@/utils/logo-alt';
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
 * The look of the app `appId`, for a screen outside PassflowProvider.
 *
 * Writes the theme's variables onto the document root and returns the rest for the screen's chrome. Empty until the
 * theme is read, and for good when there is no `appId` or the theme cannot be read: that is the default look. Another
 * `appId` starts again from the default look.
 */
export const useSignOutLook = (appId: string | undefined): SignOutLook => {
  const [theme, setTheme] = useState<LoginWebAppTheme | null>(null);
  const applied = useRef(false);

  useEffect(() => {
    if (!appId) return;
    let cancelled = false;
    readTheme(appId).then(
      (read) => {
        if (!cancelled) setTheme(read);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
      setTheme(null);
    };
  }, [appId]);

  const scheme = theme && (isDark(theme) ? 'dark' : 'light');
  const style = theme && (scheme === 'dark' ? theme.dark_style : theme.light_style);

  useIsomorphicLayoutEffect(() => {
    // Only variables written here are removed: the page may have set its own.
    if (style || applied.current) {
      applyLoginThemeStyles(document.documentElement, style ?? {}, (style && scheme) || undefined);
    }
    applied.current = Boolean(style);
  }, [style, scheme]);

  if (!theme) return {};
  return {
    customCss: style?.custom_css,
    customLogo: style?.logo_url,
    customLogoAlt: logoAlt(theme.application_name),
    removeBranding: theme.remove_passflow_logo,
  };
};
