import type { LoginWebAppTheme } from '@passflow/core';
import type { PassflowTheme } from '@/context/theme-context';
import { applyLoginTheme } from '@/utils/login-theme';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';

/**
 * Writes the `theme` prop on the page, over what the provider holds of the admin panel's theme. Here and not in the
 * screens: a component on the app's own page reads no settings, and they may be missing. Without the prop it does nothing.
 */
export const usePageTheme = (theme: PassflowTheme | undefined, loginTheme: LoginWebAppTheme | undefined): void => {
  // An app may write its theme inline. One with only `components` writes nothing, so what the page set itself stays.
  const key = theme && (theme.colors || theme.radius) ? JSON.stringify([theme.colors, theme.radius]) : undefined;
  useIsomorphicLayoutEffect(() => {
    if (!key || !theme) return;
    const root = document.documentElement;
    applyLoginTheme(root, loginTheme, theme);
    return () => applyLoginTheme(root, loginTheme, theme.radius ? { radius: undefined } : {});
  }, [key, loginTheme]);
};
