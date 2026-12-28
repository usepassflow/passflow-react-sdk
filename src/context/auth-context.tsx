import {
  type LogOutOptions,
  type LogOutResult,
  type ParsedTokens,
  type PassflowError,
  PassflowEvent,
  type PassflowSubscriber,
  type SessionExpiredReason,
  type Tokens,
} from '@passflow/core';
import {
  createContext,
  type FC,
  type PropsWithChildren,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useHydrated } from '../hooks/use-hydrated';
import { usePassflow } from '../hooks/use-passflow';
import { recoveryCodesShown } from '../utils/recovery-codes-shown';
import { PassflowContext } from './passflow-context';

export type SessionExpiredHandler = (reason: SessionExpiredReason) => void;

export type AuthContextValue = {
  /**
   * Reads the session now. On a server-rendered page, render from `isSignedIn` instead: the server has no session, so
   * output that calls this during render differs between the server and the browser.
   */
  isAuthenticated: () => boolean;
  /**
   * Whether a user is signed in. Updates on sign-in, sign-up, token refresh, a restored session, sign-out and session
   * expiry, so a component can render on it.
   */
  isSignedIn: boolean;
  /**
   * Signs the user out. After a hosted sign-in core then leaves the page for the hosted login's sign-out, which ends
   * at `postLogoutRedirectUri`, so code after `await logout()` may not run. Answers core's result: `samlLogoutUrl` when
   * the session came from a SAML connection whose identity provider should end its session too (`followSamlLogout`
   * sends the browser there).
   */
  logout: (options?: LogOutOptions) => Promise<LogOutResult>;
  isLoading: boolean;
  isSessionExpired: boolean;
  /**
   * With the provider's `hostedSession`: the page's session is being read, so `isSignedIn` is not known yet. Always
   * false otherwise, and on a page that reads no session.
   */
  isSessionLoading: boolean;
  /** With the provider's `hostedSession`: why the session could not be read. It does not mean signed out. */
  sessionError?: PassflowError;
  /** With the provider's `hostedSession`: reads the session again. Does nothing otherwise. */
  retrySession: () => void;
  getTokens: (doRefresh: boolean) => Promise<{ tokens: Tokens | undefined; parsedTokens: ParsedTokens | undefined }>;
};

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const noSessionToRetry = () => undefined;
const sessionStateOnServer = () => undefined;

export type AuthProviderProps = PropsWithChildren<{
  /**
   * Called when the session has really ended: last auth strike, no successor token pair
   * in time, or another user's tokens in storage. A transient refresh failure keeps the
   * session and does not call this. Use this to redirect to your login page, a moment later and
   * only if nobody is signed in by then: another user's `SignIn` can follow at once.
   */
  onSessionExpired?: SessionExpiredHandler;
}>;

export const AuthProvider: FC<AuthProviderProps> = ({ children, onSessionExpired }) => {
  const passflow = usePassflow();
  const hydrated = useHydrated();
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [isSessionExpired, setIsSessionExpired] = useState<boolean>(false);
  const [isSignedIn, setIsSignedIn] = useState<boolean>(() => passflow.isAuthenticated());
  // Another instance has a session of its own: nothing may render with that of the last one.
  const [readFrom, setReadFrom] = useState(passflow);
  if (readFrom !== passflow) {
    setReadFrom(passflow);
    setIsSignedIn(passflow.isAuthenticated() && !recoveryCodesShown.current);
  }

  const latest = useRef(isSignedIn);
  const show = useCallback(() => setIsSignedIn(latest.current && !recoveryCodesShown.current), []);
  const read = useCallback(() => {
    latest.current = passflow.isAuthenticated();
    show();
  }, [passflow, show]);

  useEffect(() => {
    // The session may have changed between the first render and this subscription.
    read();
    // React 18 renders a move of the address before a change made outside an event: a sign-in that then opens a page
    // would show it signed out, and the page could send the user back. Set in this event, both render together.
    // Recovery codes show over a session no event has told of yet: the user may leave them with this move.
    const onMove = () => (recoveryCodesShown.current ? read() : show());
    window.addEventListener('popstate', onMove);
    const subscriber: PassflowSubscriber = {
      onAuthChange: (eventType, payload) => {
        read();
        if (eventType === PassflowEvent.SessionExpired) {
          const reason = (payload as { reason?: SessionExpiredReason })?.reason ?? 'refresh_failed';
          setIsSessionExpired(true);
          onSessionExpired?.(reason);
        } else if (
          eventType === PassflowEvent.SignIn ||
          eventType === PassflowEvent.Register ||
          eventType === PassflowEvent.SessionRestored ||
          // How a sign-in in another tab can arrive here.
          (eventType === PassflowEvent.Refresh && passflow.isAuthenticated())
        ) {
          // Reset session expired state once there is a session again
          setIsSessionExpired(false);
        }
      },
    };

    passflow.subscribe(subscriber, [
      PassflowEvent.SessionExpired,
      PassflowEvent.SignIn,
      PassflowEvent.Register,
      PassflowEvent.Refresh,
      PassflowEvent.SessionRestored,
      PassflowEvent.SignOut,
      PassflowEvent.TokenCacheExpired,
    ]);

    return () => {
      window.removeEventListener('popstate', onMove);
      passflow.unsubscribe(subscriber);
    };
  }, [passflow, read, show, onSessionExpired]);

  const hosted = useContext(PassflowContext)?.hosted;
  const subscribeToSession = useCallback(
    (onChange: () => void) => {
      if (!passflow.hostedSession) return () => undefined;
      const subscriber: PassflowSubscriber = { onAuthChange: onChange };
      passflow.subscribe(subscriber, [PassflowEvent.HostedSessionChanged]);
      return () => passflow.unsubscribe(subscriber);
    },
    [passflow],
  );
  // Read in render, so a replaced instance reads as loading at once and never as signed out.
  const sessionState = useSyncExternalStore(subscribeToSession, () => passflow.hostedSession?.state, sessionStateOnServer);
  const readsSession = hosted?.pageSession !== undefined;

  const isAuthenticated = useCallback(() => passflow.isAuthenticated(), [passflow]);

  const getTokens = useCallback(
    async (doRefresh: boolean) => {
      setIsLoading(true);

      try {
        const tokens = await passflow.getTokens(doRefresh);
        const parsedTokens = tokens ? passflow.getParsedTokens() : undefined;

        return {
          tokens,
          parsedTokens,
        };
      } catch (e) {
        return {
          tokens: undefined,
          parsedTokens: undefined,
        };
      } finally {
        setIsLoading(false);
      }
    },
    [passflow],
  );

  const logout = useCallback(
    async (options?: LogOutOptions): Promise<LogOutResult> => {
      try {
        return await passflow.logOut(options);
      } finally {
        read();
      }
    },
    [passflow, read],
  );

  const value = {
    isAuthenticated,
    isSignedIn: passflow.hostedSession ? sessionState?.status === 'signed-in' : hydrated && isSignedIn,
    logout,
    isLoading,
    isSessionExpired,
    isSessionLoading: readsSession && (sessionState === undefined || sessionState.status === 'loading'),
    sessionError: readsSession && sessionState?.status === 'error' ? sessionState.error : undefined,
    retrySession: hosted?.retry ?? noSessionToRetry,
    getTokens,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
