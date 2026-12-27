// Dev only (not in the package): the flow at /session plus a probe that renders nothing and writes what useUser() and
// useMembership() return to `window.passflowSession`, so a browser run against a real server can read the hooks.
// `?scopes=phone` adds `phone` to core's default scopes; without it the provider gets no scopes.
import { DEFAULT_SCOPES, type UserMembership } from '@passflow/core';
import { useEffect } from 'react';
import { PassflowFlow } from '@/components/flow';
import { PassflowProvider } from '@/components/provider';
import { useMembership, usePassflow, useUser } from '@/hooks';
import type { PassflowUser } from '@/hooks/use-user';
import { passflowConfig } from './app';

declare global {
  interface Window {
    passflowSession?: { user: PassflowUser; membership: UserMembership | null };
    passflowSignOut?: () => Promise<unknown>;
  }
}

const SessionProbe = () => {
  const user = useUser();
  const membership = useMembership();
  const passflow = usePassflow();

  useEffect(() => {
    window.passflowSession = { user, membership: membership ?? null };
    window.passflowSignOut = () => passflow.logOut();
  }, [user, membership, passflow]);

  return null;
};

const withPhone = new URLSearchParams(window.location.search).get('scopes') === 'phone';

export const SessionApp = () => (
  <PassflowProvider
    url={passflowConfig.url}
    appId={passflowConfig.appId}
    scopes={withPhone ? [...DEFAULT_SCOPES, 'phone'] : undefined}
    router='react-router'
    signInRequired={false}
  >
    <SessionProbe />
    <PassflowFlow pathPrefix='/session' />
  </PassflowProvider>
);
