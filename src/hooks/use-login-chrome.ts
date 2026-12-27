import type { LoginWebAppTheme } from '@passflow/core';
import { useContext } from 'react';
import type { LoginScreenChrome } from '@/components/ui/login-screen';
import { PassflowContext } from '@/context';
import { logoAlt } from '@/utils/logo-alt';

export type LoginAppChrome = Pick<LoginScreenChrome, 'customCss' | 'customLogo' | 'customLogoAlt' | 'removeBranding'>;

const isDark = ({ color_scheme }: LoginWebAppTheme): boolean => {
  if (color_scheme === 'dark' || color_scheme === 'light') return color_scheme === 'dark';
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches;
};

/**
 * The app's logo, custom CSS and branding choice for a login screen's chrome, from the settings the provider already
 * holds.
 *
 * It only reads: it loads nothing and writes no theme variables, so a form embedded in an app's own page stays as it
 * was. Empty until some screen has loaded the settings with `useAppSettings`, and outside a `PassflowProvider`.
 */
export const useLoginChrome = (): LoginAppChrome => {
  const appSettings = useContext(PassflowContext)?.state.appSettings;
  if (!appSettings) return {};

  const theme = appSettings.login_app_theme;
  const style = theme && (isDark(theme) ? theme.dark_style : theme.light_style);
  return {
    customCss: style?.custom_css,
    customLogo: style?.logo_url,
    customLogoAlt: logoAlt(theme?.application_name),
    removeBranding: theme?.remove_passflow_logo,
  };
};
