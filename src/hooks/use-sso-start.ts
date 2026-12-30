import { useEffect, useState } from 'react';
import { useFederatedStartError } from './use-federated-start-error';

/**
 * `useFederatedStartError` that also starts SSO connections with `begin`. `pendingId` is the connection being started,
 * until the page leaves or the start fails.
 */
export const useSsoStart = (begin: (connectionId: string, loginHint?: string) => void) => {
  const watched = useFederatedStartError();
  const [startedId, setStartedId] = useState<string>();

  // Browser Back from the identity provider can restore this page as it was left. The start is over by then.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setStartedId(undefined);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  return {
    ...watched,
    pendingId: watched.error ? undefined : startedId,
    startSso: (connectionId: string, loginHint?: string) => {
      setStartedId(connectionId);
      watched.start(() => begin(connectionId, loginHint));
    },
    clear: () => {
      setStartedId(undefined);
      watched.clear();
    },
  };
};
