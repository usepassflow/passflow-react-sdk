import { SERVICE_UNAVAILABLE_ERROR_ID } from '@passflow/core';
import { useContext, useEffect, useRef, useState } from 'react';
import { hasFollowedOIDCRedirect } from '@/components/provider/passflow-provider';
import { HostedFlowContext, InAppAddressContext, NavigationContext, PassflowContext, routes, useSearchSource } from '@/context';
import {
  getUrlWithTokens,
  type HostedPlace,
  type IssuedAddress,
  inAppPath,
  isSafeTarget,
  isSameOriginPath,
  isSignInPage,
  judgeTarget,
  setupErrorMessageFrom,
  type TargetVerdict,
  withJoinedTenant,
} from '@/utils';
import { afterPasswordReset } from '@/utils/after-password-reset';
import { forgetUsedInvitation } from '@/utils/used-invitation';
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
  | 'setup'
  | 'start-from-app'
  | 'session-error'
  | 'joined-refused'
  | 'joined-signed-out';

/**
 * How every sign-in ends once the user holds tokens, in this order:
 * 1. With no target, or a target that is the sign-in page itself, the user stays and is told they are signed in.
 * 2. A path on this page's origin is a plain navigation. It carries no tokens. So is the full address a flow names
 *    when that flow follows the address bar (see `InAppAddressContext`): it moves to its path. The address is matched
 *    by that path, so a server answer that spells it otherwise moves in the app too.
 * 3. Anything else is left for. A target that came with the request (a prop, the URL, a token or a response) is
 *    validated by the server first and the user goes to the address it returns. If the server refuses, fails, or
 *    Passflow cannot be reached at all, nothing is sent: `ending` says which, and `retry` asks again. The app's own
 *    default redirect is its operator's configuration and is not checked. The source decides, not the value. A refusal
 *    because the app is not set up for this page is `setup`, which asking again cannot change.
 * 4. Tokens go in the URL only for an app in Simple mode; in SDK mode the user goes to the address with nothing, and
 *    the app's SDK starts the sign-in. If the app's mode cannot be read, nothing is sent and `ending` is
 *    `unavailable`.
 *
 * With the provider's `hostedSession` there are no tokens to send, and the caller's targets are ignored unless they are
 * `issued`: an address the server gave with the sign-in it accepted. That one goes first, checked by the server when it
 * is on another origin. Then comes the flow's own target, as the flow judged it. "Signed in" shows only once the
 * session has been read.
 *
 * While the provider asks for the sign-in itself, the page the user asked for goes before every other target.
 *
 * The first sign-in after a password reset goes where the reset link leads, as to a requested address: after the page the
 * user asked for, before the page's own target. With a `hostedSession` only when nothing else names an address. Never
 * after an invitation.
 *
 * The end takes the place of the last screen in the history: that address can hold a used token, which the page would
 * send again on Back. With a `hostedSession` the last screen stays. An invitation the sign-in used leaves the history
 * with the page, whatever screens held it (`forgetUsedInvitation`).
 *
 * After an accepted invitation its address gets the joined tenant (`withJoinedTenant`), last: the server and the flow
 * judge the address without it.
 *
 * A refused address after a proven join is `joined-refused`: the person has joined, whatever the address.
 *
 * A join can end the session. So an ending of one that stays here shows only after a read: `joined-signed-out` when the
 * session is over, else the ending itself.
 */
export const useSignInEnding = () => {
  const passflow = usePassflow();
  const context = useContext(PassflowContext);
  const handOff = context?.state.handOff;
  const hosted = context?.hosted;
  const flow = useContext(HostedFlowContext);
  const inAppAddress = useContext(InAppAddressContext);
  const searchSource = useSearchSource();
  const { navigate, signInPath } = useNavigation();
  const { gate } = useContext(NavigationContext);
  // `confirming` shows as `checking`: the sign-in is done and its session is not confirmed yet.
  const [ending, setEnding] = useState<SignInEnding | 'confirming'>('none');
  // The external ending last started, for `retry`: a requested target is checked again, the app default is not.
  const lastEnding = useRef<{ target: string; checked: boolean; tenantId?: string } | null>(null);
  // A screen that starts its request on mount holds this render's closure, from before the flow registered its path.
  const latestSignInPath = useRef(signInPath);
  latestSignInPath.current = signInPath;
  const isJoin = useRef(false);
  // The server accepted the invitation, here or with the sign-in.
  const hasJoined = useRef(false);
  // What a join shows if its session still lives.
  const joinEnding = useRef<'signed-in' | 'refused' | 'joined-refused' | 'start-from-app'>('signed-in');
  const signInHold = hosted?.signInHold;

  // An effect sees the latest instance: the sign-in may have finished on one the provider has replaced since.
  useEffect(() => {
    if (ending !== 'confirming') return;
    const session = passflow.hostedSession;
    const joined = isJoin.current;
    if (!session || (!joined && session.state.status === 'signed-in')) {
      setEnding('signed-in');
      return;
    }
    const kept = joined ? joinEnding.current : 'signed-in';
    const hold = {};
    if (joined && signInHold) signInHold.current = hold;
    const release = () => {
      if (signInHold?.current === hold) signInHold.current = undefined;
    };
    let current = true;
    void session.refresh().then(({ status }) => {
      release();
      if (!current) return;
      if (joined && status === 'signed-out') setEnding('joined-signed-out');
      else setEnding(status !== 'signed-in' && kept === 'signed-in' ? 'session-error' : kept);
    });
    return () => {
      current = false;
      release();
    };
  }, [ending, passflow, signInHold]);

  const stop = (reason: 'refused' | 'start-from-app') => {
    const shown = reason === 'refused' && hasJoined.current ? 'joined-refused' : reason;
    joinEnding.current = shown;
    setEnding(isJoin.current ? 'confirming' : shown);
  };

  const handOver = async (address: string) => {
    if (!isSafeTarget(address)) {
      stop('refused');
      return;
    }
    setEnding('checking');
    if (passflow.hostedSession) {
      await forgetUsedInvitation(false);
      window.location.href = address;
      return;
    }
    let pkceEnabled: boolean | undefined;
    try {
      pkceEnabled = (await passflow.getAppSettings())?.pkce_enabled;
    } catch (error) {
      setEnding(setupErrorMessageFrom(error) === null ? 'unavailable' : 'setup');
      return;
    }
    // Only a mode positively known to be Simple gets tokens in the URL.
    const landing = pkceEnabled === false ? await getUrlWithTokens(passflow, address, 'hash', handOff) : address;
    await forgetUsedInvitation(true);
    window.location.replace(landing);
  };

  const leaveFor = async (target: string, tenantId?: string) => {
    setEnding('checking');
    let address: string;
    try {
      address = await passflow.checkRedirectUrl(target);
    } catch (error) {
      const id = (error as { id?: string } | undefined)?.id;
      if (id === REDIRECT_NOT_REGISTERED) stop('refused');
      else if (id === SERVICE_UNAVAILABLE_ERROR_ID) setEnding('service-unavailable');
      else setEnding(setupErrorMessageFrom(error) === null ? 'unavailable' : 'setup');
      return;
    }
    await handOver(withJoinedTenant(address, tenantId));
  };

  const takeAfterReset = (joined: boolean): string | undefined => {
    const address = afterPasswordReset.current;
    afterPasswordReset.current = undefined;
    return joined || new URLSearchParams(searchSource.read()).has('invite_token') ? undefined : address;
  };

  const finishHosted = async (requested: IssuedAddress | undefined, afterReset: string | undefined) => {
    const kept = hosted?.issuedAddress.current;
    if (hosted) hosted.issuedAddress.current = undefined;
    const { address: given, tenantId, isInferred } = requested ?? kept ?? {};
    const address = given || (flow && flow.target.kind !== 'none' ? undefined : afterReset);
    hasJoined.current = isJoin.current || (tenantId !== undefined && !isInferred);

    let verdict: TargetVerdict = { kind: 'none' };
    if (address) {
      if (!isSafeTarget(address)) {
        stop('refused');
        return;
      }
      const { href, origin } = window.location;
      if (new URL(address, href).origin !== origin) {
        lastEnding.current = { target: address, checked: true, tenantId };
        await leaveFor(address, tenantId);
        return;
      }
      const path = latestSignInPath.current ?? routes.signin.path;
      const place: HostedPlace = flow?.place ?? { href, mount: path.replace(/\/[^/]*$/, ''), signInPath: path };
      verdict = judgeTarget(address, place);
    } else if (!requested && flow) {
      verdict = flow.target;
    }

    if (verdict.kind === 'valid') {
      setEnding('checking');
      await forgetUsedInvitation(false);
      // The flow's own target is no invitation's address.
      window.location.assign(address ? withJoinedTenant(verdict.url, tenantId) : verdict.url);
    } else if (verdict.kind === 'invalid') {
      stop('start-from-app');
    } else {
      joinEnding.current = 'signed-in';
      // A page that does not read the session has nothing to confirm.
      setEnding(hosted?.pageSession ? 'confirming' : 'signed-in');
    }
  };

  const replaceWith = async (to: string) => {
    // Waits only when it has to: the app must not show at the sign-in's address first.
    const forgotten = forgetUsedInvitation(true);
    if (forgotten) await forgotten;
    navigate({ to, replace: true });
  };

  const finishSignIn = async (
    requested?: string | null,
    appDefault?: string | null,
    { issued = false, joined = false, joinedTenantId }: { issued?: boolean; joined?: boolean; joinedTenantId?: string } = {},
  ) => {
    isJoin.current = joined;
    // An OIDC parent's redirect is already under way: a second navigation would break it.
    if (hasFollowedOIDCRedirect()) return;
    const afterReset = takeAfterReset(joined);
    if (passflow.hostedSession) {
      await finishHosted(issued ? { address: requested || undefined, tenantId: joinedTenantId } : undefined, afterReset);
      return;
    }
    const asked = afterReset || requested;
    const target = gate?.takeAskedPage() ?? (asked || appDefault);
    if (!target || isSignInPage(target, latestSignInPath.current)) {
      setEnding('signed-in');
    } else if (inAppAddress && inAppPath(target) === inAppAddress.path) {
      await replaceWith(inAppAddress.path);
    } else if (isSameOriginPath(target)) {
      await replaceWith(target);
    } else if (asked) {
      lastEnding.current = { target: asked, checked: true };
      await leaveFor(asked);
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
    void (last.checked ? leaveFor(last.target, last.tenantId) : handOver(last.target));
  };

  /** For a start that must not happen: the page's own target is not one a sign-in here can end at. */
  const showStartFromApp = () => setEnding('start-from-app');

  const shownEnding: SignInEnding = ending === 'confirming' ? 'checking' : ending;
  return { ending: shownEnding, retry, finishSignIn, showStartFromApp };
};
