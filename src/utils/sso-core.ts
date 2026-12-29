// Goes away with the next version of @passflow/core, which has all of this: import it from there then.
import type { AppSettings, ErrorPayload, Passflow, PassflowAuthOptions, PassflowFederatedAuthPayload } from '@passflow/core';

export type AppSettingsSsoConnection = { id: string; name: string; provider: string };

export type AppSettingsSso = {
  enabled: boolean;
  /** Every other sign-in is refused. */
  only: boolean;
  /** Of the whole service: a company's own connection is never listed. */
  connections: AppSettingsSsoConnection[];
};

export type SsoAppSettings = AppSettings & { sso?: AppSettingsSso };

export type PassflowSsoLoginPage = {
  /** Absent for a connection of the whole service. */
  company?: string;
  connection: AppSettingsSsoConnection;
};

export type PassflowSsoAuthPayload = Omit<PassflowFederatedAuthPayload, 'provider'> & { connection_id: string };

type SsoPassflow = Passflow & {
  ssoLoginPage: (connectionId: string) => Promise<PassflowSsoLoginPage>;
  ssoWithRedirect: (payload: PassflowSsoAuthPayload, options?: PassflowAuthOptions) => void;
};

export const withSso = (passflow: Passflow): SsoPassflow => passflow as SsoPassflow;

export const SSO_REDIRECT_OPERATION = 'sso.redirect' as ErrorPayload['operation'];

export const SSO_LOGIN_PAGE_NOT_FOUND_ERROR_ID = 'error.sso.login_page.not_found';
export const SSO_CONNECTION_REQUIRED_ERROR_ID = 'error.auth.flow.connection.required';
export const SSO_EMAIL_TAKEN_ERROR_ID = 'error.sso.email.taken';
