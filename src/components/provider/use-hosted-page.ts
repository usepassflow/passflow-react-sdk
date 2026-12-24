import type { HostedSession, HostedSessionState, Passflow } from '@passflow/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HostedLanding, HostedPage } from '@/context';
import type { IssuedAddress } from '@/utils/hosted-target';
import { clearInvitationReturn, readInvitationReturn } from '@/utils/invitation-return';

type UseHostedPageInput = {
  /** The provider's `hostedSession`, read once. */
  enabled: boolean;
  /** Whether this page reads the session: not under a parent, and not on the device page. */
  reads: boolean;
  passflow: Passflow;
  landing: HostedLanding;
  clearLanding: () => void;
};

/**
 * The session the hosted login page was loaded with, read once per core instance. Nothing is read while a landing or
 * its next step is owed: an older session must not answer for the person who is signing in. Ending or leaving a second
 * factor clears the landing, and that new landing object runs the read that waited.
 */
export const useHostedPage = ({
  enabled,
  reads,
  passflow,
  landing,
  clearLanding,
}: UseHostedPageInput): HostedPage | undefined => {
  const [pageSession, setPageSession] = useState<HostedSessionState>({ status: 'loading' });
  const issuedAddress = useRef<IssuedAddress | undefined>(undefined);
  // Read in the first render: the sign-in form's error text needs it there. Every page load then forgets it in the storage.
  const [invitationReturn] = useState(() => ({ current: reads ? readInvitationReturn() : undefined }));
  useEffect(() => {
    if (reads) clearInvitationReturn();
  }, [reads]);
  const signInHold = useRef<object | undefined>(undefined);
  const current = useRef(passflow);
  current.current = passflow;
  const readInstance = useRef<Passflow | null>(null);

  // Only the first answer of the current instance judges the page.
  const settle = useCallback(
    (state: HostedSessionState) => {
      if (current.current === passflow) setPageSession((known) => (known.status === 'loading' ? state : known));
    },
    [passflow],
  );
  const read = useCallback((session: HostedSession) => void session.refresh().then(settle), [settle]);

  useEffect(() => {
    const session = passflow.hostedSession;
    if (!reads || !session || readInstance.current === passflow) return;
    if (landing.kind !== 'none' && landing.kind !== 'signed-in') return;
    if (passflow.isTwoFactorVerificationRequired()) return;
    readInstance.current = passflow;
    // An instance that finished a sign-in has read the session already.
    if (session.state.status !== 'loading') settle(session.state);
    else read(session);
  }, [passflow, reads, landing, settle, read]);

  const retry = useCallback(() => {
    if (!reads || !passflow.hostedSession) return;
    setPageSession({ status: 'loading' });
    read(passflow.hostedSession);
  }, [passflow, reads, read]);

  return useMemo(
    () =>
      enabled
        ? {
            pageSession: reads ? pageSession : undefined,
            landing,
            retry,
            clearLanding,
            issuedAddress,
            invitationReturn,
            signInHold,
          }
        : undefined,
    [enabled, reads, pageSession, landing, retry, clearLanding, invitationReturn],
  );
};
