import type { FC, PropsWithChildren } from 'react';
import { LoginScreenShell } from '@/components/ui/login-screen/shell';
import { useAppSettings } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';

/**
 * Whether the app's settings are read, or failed to be. The default scopes in them replace the provider's client, and
 * then the hooks under a page start again, so a page mounts its hook only after this.
 */
export const useSettingsSettled = (): boolean => {
  const { appSettings, isError } = useAppSettings();
  return isError || Boolean(appSettings);
};

/** The whole page around an SDK card, as every login screen draws it: the app's logo, the title and the branding line. */
export const PageFrame: FC<PropsWithChildren<{ title: string }>> = ({ title, children }) => {
  // Nothing before this page has loaded the app's look.
  useAppSettings();
  return (
    <LoginScreenShell title={title} {...useLoginChrome()}>
      {children}
    </LoginScreenShell>
  );
};
