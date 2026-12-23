import { SERVICE_UNAVAILABLE_ERROR_ID } from '@passflow/core';
import { useContext, useEffect, useRef, useState } from 'react';
import { hasFollowedOIDCRedirect } from '@/components/provider/passflow-provider';
import { HostedFlowContext, InAppAddressContext, PassflowContext, routes } from '@/context';
import {
  getUrlWithTokens,
  type HostedPlace,
  inAppPath,
  isSafeTarget,
  isSameOriginPath,
  isSignInPage,
  judgeTarget,
  type TargetVerdict,
} from '@/utils';
import { useNavigation } from './use-navigation';
import { usePassflow } from './use-passflow';

const REDIRECT_NOT_REGISTERED = 'error.app.redirect.url.not.registered';

export type SignInEnding =
  | 'none'
  | 'checking'
  | 'signed-in'
  | 'refused'
  | 'unavailable'
  | 'service-unavailable'
  | 'start-from-app'
  | 'session-error';

/**
 * How every sign-in ends once the user holds tokens, in this order:
 * 1. With no target, or a target that is the sign-in page itself, the user stays and is told they are signed in.
 * 2. A path on this page's origin is a plain navigation. It carries no tokens. So is the full address a flow names
 *    when that flow follows the address bar (see `InAppAddressContext`): it moves to its path. The address is matched
 *    by that path, so a server answer that spells it otherwise moves in the app too.
 * 3. Anything else is left for. A target that came with the request (a prop, the URL, a token or a response) is
 *    validated by the server first and the user goes to the address it returns. If the server refuses, fails, or
 *    Passflow cannot be reached at all, nothing is sent: `ending` says which, and `retry` asks again. The app's own
 *    default redirect is its operator's configuration and is not checked. The source decides, not the value.
 * 4. Tokens go in the URL only for an app in Simple mode; in SDK mode the user goes to the address with nothing, and
 *    the app's SDK starts the sign-in. If the app's mode cannot be read, nothing is sent and `ending` is
 *    `unavailable`.
 *
 * With the provider's `hostedSession` there are no tokens to send, and the caller's targets are ignored unless they are
 * `issued`: an address the server gave with the sign-in it accepted. That one goes first, checked by the server when it
 * is on another origin. Then comes the flow's own target, as the flow judged it. "Signed in" shows only once the
 * session has been read.
 */
export const useSignInEnding = () => {
  const passflow = usePassflow();
  const context = useContext(PassflowContext);
  const handOff = context?.state.handOff;
  const hosted = context?.hosted;
  const flow = useContext(HostedFlowContext);
  const inAppAddress = useContext(InAppAddressContext);
  const { navigate, signInPath } = useNavigation();
  // `confirming` shows as `checking`: the sign-in is done and its session is not confirmed yet.
  const [ending, setEnding] = useState<SignInEnding | 'confirming'>('none');
  // The external ending last started, for `retry`: a requested target is checked again, the app default is not.
  const lastEnding = useRef<{ target: string; checked: boolean } | null>(null);
  // A screen that starts its request on mount holds this render's closure, from before the flow registered its path.
  const latestSignInPath = useRef(signInPath);
  latestSignInPath.current = signInPath;

  // An effect sees the latest instance: the sign-in may have finished on one the provider has replaced since.
  useEffect(() => {
    if (ending !== 'confirming') return;
    const session = passflow.hostedSession;
    if (!session || session.state.status === 'signed-in') {
      setEnding('signed-in');
      return;
    }
    let current = true;
    void session.refresh().then(({ status }) => {
      if (current) setEnding(status === 'signed-in' ? 'signed-in' : 'session-error');
    });
    return () => {
      current = false;
    };
  }, [ending, passflow]);

  const handOver = async (address: string) => {
    if (!isSafeTarget(address)) {
      setEnding('refused');
      return;
    }
    setEnding('checking');
    if (passflow.hostedSession) {
      window.location.href = address;
      return;
    }
    let pkceEnabled: boolean | undefined;
    try {
      pkceEnabled = (await passflow.getAppSettings())?.pkce_enabled;
    } catch {
      setEnding('unavailable');
      return;
    }
    // Only a mode positively known to be Simple gets tokens in the URL.
    window.location.href = pkceEnabled === false ? await getUrlWithTokens(passflow, address, 'hash', handOff) : address;
  };

  const leaveFor = async (target: string) => {
    setEnding('checking');
    let address: string;
    try {
      address = await passflow.checkRedirectUrl(target);
    } catch (error) {
      const id = (error as { id?: string } | undefined)?.id;
      if (id === REDIRECT_NOT_REGISTERED) setEnding('refused');
      else if (id === SERVICE_UNAVAILABLE_ERROR_ID) setEnding('service-unavailable');
      else setEnding('unavailable');
      return;
    }
    await handOver(address);
  };

  const finishHosted = async (requested: string | null | undefined, issued: boolean) => {
    const kept = hosted?.issuedAddress.current;
    if (hosted) hosted.issuedAddress.current = undefined;
    const address = issued ? requested : kept;

    let verdict: TargetVerdict = { kind: 'none' };
    if (address) {
      if (!isSafeTarget(address)) {
        setEnding('refused');
        return;
      }
      const { href, origin } = window.location;
      if (new URL(address, href).origin !== origin) {
        lastEnding.current = { target: address, checked: true };
        await leaveFor(address);
        return;
      }
      const path = latestSignInPath.current ?? routes.signin.path;
      const place: HostedPlace = flow?.place ?? { href, mount: path.replace(/\/[^/]*$/, ''), signInPath: path };
      verdict = judgeTarget(address, place);
    } else if (!issued && flow) {
      verdict = flow.target;
    }

    if (verdict.kind === 'valid') {
      setEnding('checking');
      window.location.assign(verdict.url);
    } else if (verdict.kind === 'invalid') {
      setEnding('start-from-app');
    } else {
      // A page that does not read the session has nothing to confirm.
      setEnding(hosted?.pageSession ? 'confirming' : 'signed-in');
    }
  };

  const finishSignIn = async (
    requested?: string | null,
    appDefault?: string | null,
    { issued = false }: { issued?: boolean } = {},
  ) => {
    // An OIDC parent's redirect is already under way: a second navigation would break it.
    if (hasFollowedOIDCRedirect()) return;
    if (passflow.hostedSession) {
      await finishHosted(requested, issued);
      return;
    }
    const target = requested || appDefault;
    if (!target || isSignInPage(target, latestSignInPath.current)) {
      setEnding('signed-in');
    } else if (inAppAddress && inAppPath(target) === inAppAddress.path) {
      navigate({ to: inAppAddress.path });
    } else if (isSameOriginPath(target)) {
      navigate({ to: target });
    } else if (requested) {
      lastEnding.current = { target: requested, checked: true };
      await leaveFor(requested);
    } else {
      lastEnding.current = { target, checked: false };
      await handOver(target);
    }
  };

  const retry = () => {
    if (ending === 'session-error') {
      setEnding('confirming');
      return;
    }
    const last = lastEnding.current;
    if (!last) return;
    void (last.checked ? leaveFor(last.target) : handOver(last.target));
  };

  /** For a start that must not happen: the page's own target is not one a sign-in here can end at. */
  const showStartFromApp = () => setEnding('start-from-app');

  const shownEnding: SignInEnding = ending === 'confirming' ? 'checking' : ending;
  return { ending: shownEnding, retry, finishSignIn, showStartFromApp };
};
