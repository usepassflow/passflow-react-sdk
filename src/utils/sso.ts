import type { AppSettingsSsoConnection, SsoAppSettings } from './sso-core';

/**
 * What the forms offer of SSO. An app with `isEnabled` and no connections has only companies' own ones, which are never
 * listed. `isOnly`: the listed connections are the only way to sign in.
 */
export const ssoOf = (
  appSettings: SsoAppSettings | null | undefined,
): { isEnabled: boolean; connections: AppSettingsSsoConnection[]; isOnly: boolean } => {
  const sso = appSettings?.sso;
  return sso?.enabled
    ? { isEnabled: true, connections: sso.connections ?? [], isOnly: sso.only }
    : { isEnabled: false, connections: [], isOnly: false };
};
