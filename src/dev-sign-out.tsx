// Dev only (not in the package): the sign-out confirmation as the hosted login app mounts it on /web/signout, for a
// manual run in a real browser. It calls the server by relative paths, so the page must be served from the server's
// origin (or through a proxy that forwards /oidc/* and /user/* to it). Like the hosted login app, it hands the flow the
// page's own client, so the sign-out also ends the session signed in on /hosted.
import { Passflow } from '@passflow/core';
import { useMemo } from 'react';
import { SignOutFlow } from '@/components/flow';

export const SignOutApp = () => {
  const passflow = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return new Passflow({
      url: window.location.origin,
      appId: params.get('appid') || params.get('app_id') || undefined,
      parseQueryParams: false,
    });
  }, []);
  return <SignOutFlow passflow={passflow} />;
};
