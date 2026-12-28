import type { AppSettings, LoginWebAppTheme, Passflow } from '@passflow/core';
import { useCallback, useContext, useRef } from 'react';
import { PassflowContext, type PassflowTheme, ThemeContext } from '@/context';
import { applyLoginTheme } from '@/utils/login-theme';

// :root works these out from other colours, and the dialog inherits the result, not the rule.
const DERIVED = [
  ['--passflow-warning', '--passflow-warning-default', 'var(--passflow-theme-warning, var(--passflow-warning-default))'],
  ['--passflow-focus-color', '--passflow-primary-color', 'var(--passflow-primary-color)'],
  ['--passflow-link-color', '--passflow-primary-color', 'var(--passflow-primary-color)'],
] as const;

const wear = (dialog: HTMLElement, loginTheme?: LoginWebAppTheme, theme?: PassflowTheme) => {
  // The page wears the `theme` prop, and the dialog inherits it.
  if (!loginTheme) return;
  const page = getComputedStyle(document.documentElement);
  // An app's own value of a derived colour stays.
  for (const [name, source, value] of DERIVED) {
    if (page.getPropertyValue(name) === page.getPropertyValue(source)) dialog.style.setProperty(name, value);
  }
  applyLoginTheme(dialog, loginTheme, theme);
};

/**
 * A ref for a dialog on an app page, where no sign-in screen has set the login theme (after a reload, for example): sets
 * the theme on the dialog alone, from the settings the provider holds, else reads them when the dialog opens. Unread, the
 * default look stays.
 */
export const useDialogTheme = () => {
  const context = useContext(PassflowContext);
  const theme = useContext(ThemeContext);
  const passflow = context?.passflow;
  const held = context?.state.appSettings;
  // Kept with the client that read them: another client can be another app's.
  const read = useRef<{ passflow: Passflow; settings: Promise<AppSettings> }>(undefined);

  return useCallback(
    (dialog: HTMLElement | null) => {
      if (!dialog || !passflow) return;
      if (held) {
        wear(dialog, held.login_app_theme, theme);
        return;
      }
      if (read.current?.passflow !== passflow) read.current = { passflow, settings: passflow.getAppSettings() };
      read.current.settings.then(
        ({ login_app_theme }) => wear(dialog, login_app_theme, theme),
        () => undefined,
      );
    },
    [passflow, held, theme],
  );
};
