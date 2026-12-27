import type { AppSettings, LoginWebAppTheme } from '@passflow/core';
import { useCallback, useContext, useRef } from 'react';
import { PassflowContext } from '@/context';
import { applyLoginThemeStyles, isDarkTheme } from '@/utils/login-theme';

// :root works these out from other colours, and the dialog inherits the result, not the rule.
const DERIVED = [
  ['--passflow-warning', '--passflow-warning-default', 'var(--passflow-theme-warning, var(--passflow-warning-default))'],
  ['--passflow-focus-color', '--passflow-primary-color', 'var(--passflow-primary-color)'],
  ['--passflow-link-color', '--passflow-primary-color', 'var(--passflow-primary-color)'],
] as const;

const wear = (dialog: HTMLElement, theme?: LoginWebAppTheme) => {
  if (!theme) return;
  const dark = isDarkTheme(theme);
  const page = getComputedStyle(document.documentElement);
  // An app's own value of a derived colour stays.
  for (const [name, source, value] of DERIVED) {
    if (page.getPropertyValue(name) === page.getPropertyValue(source)) dialog.style.setProperty(name, value);
  }
  applyLoginThemeStyles(dialog, (dark ? theme.dark_style : theme.light_style) ?? {}, dark ? 'dark' : 'light');
};

/**
 * A ref for a dialog on an app page, where no sign-in screen has set the login theme (after a reload, for example): sets
 * the theme on the dialog alone, from the settings the provider holds, else reads them when the dialog opens. Unread, the
 * default look stays.
 */
export const useDialogTheme = () => {
  const context = useContext(PassflowContext);
  const passflow = context?.passflow;
  const held = context?.state.appSettings;
  const settings = useRef<Promise<AppSettings>>(undefined);

  return useCallback(
    (dialog: HTMLElement | null) => {
      if (!dialog || !passflow) return;
      if (held) {
        wear(dialog, held.login_app_theme);
        return;
      }
      settings.current ??= passflow.getAppSettings();
      settings.current.then(
        ({ login_app_theme }) => wear(dialog, login_app_theme),
        () => undefined,
      );
    },
    [passflow, held],
  );
};
