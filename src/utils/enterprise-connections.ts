import type { AppSettings } from '@passflow/core';

/** True when the app has an SSO connection. A server that sends no `connections` counts as none. */
export const hasEnterpriseConnections = (appSettings: AppSettings | null | undefined): boolean =>
  (appSettings?.connections?.length ?? 0) > 0;
