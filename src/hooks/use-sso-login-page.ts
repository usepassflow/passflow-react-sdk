import type { Passflow } from '@passflow/core';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { PassflowContext } from '@/context';
import { serverErrorIdFrom, serverMessageFor, ssoLoginPageFailedMessage } from '@/utils/auth-error';
import { type PassflowSsoLoginPage, SSO_LOGIN_PAGE_NOT_FOUND_ERROR_ID, withSso } from '@/utils/sso-core';
import { usePassflow } from './use-passflow';

export type SsoLoginPageState =
  | { kind: 'loading' }
  | ({ kind: 'ready' } & PassflowSsoLoginPage)
  | { kind: 'not-found' }
  | { kind: 'failed'; message: string };

export type UseSsoLoginPage = {
  state: SsoLoginPageState;
  /** Reads the page again, after `failed`. */
  retry: () => void;
};

type Read = { passflow: Passflow; connectionId: string };

const LOADING: SsoLoginPageState = { kind: 'loading' };

/** What a company's login page shows: the company's name and its connection. */
export const useSsoLoginPage = (connectionId: string): UseSsoLoginPage => {
  const passflow = usePassflow();
  const appId = useContext(PassflowContext)?.state.appId;
  const [answer, setAnswer] = useState<(Read & { state: SsoLoginPageState }) | null>(null);
  // The last read: only its answer is shown, and StrictMode's second effect run finds it and does not read again.
  const lastRead = useRef<Read | null>(null);

  const read = useCallback(() => {
    const current = { passflow, connectionId };
    lastRead.current = current;
    setAnswer(null);
    const show = (state: SsoLoginPageState) => {
      if (lastRead.current === current) setAnswer({ ...current, state });
    };
    withSso(passflow)
      .ssoLoginPage(connectionId)
      .then(
        (page) => show({ kind: 'ready', ...page }),
        (error) =>
          show(
            serverErrorIdFrom(error) === SSO_LOGIN_PAGE_NOT_FOUND_ERROR_ID
              ? { kind: 'not-found' }
              : { kind: 'failed', message: serverMessageFor(error) ?? ssoLoginPageFailedMessage },
          ),
      );
  }, [passflow, connectionId]);

  useEffect(() => {
    if (!appId) return;
    if (lastRead.current?.passflow === passflow && lastRead.current.connectionId === connectionId) return;
    read();
  }, [appId, passflow, connectionId, read]);

  // On the first render after a change the answer is still the one for the older id.
  const isCurrent = answer?.passflow === passflow && answer.connectionId === connectionId;
  return { state: isCurrent ? answer.state : LOADING, retry: read };
};
