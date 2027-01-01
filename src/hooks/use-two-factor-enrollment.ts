import {
  PassflowEvent,
  type PassflowSubscriber,
  TokenDeliveryMode,
  type TwoFactorEnrollmentConfirmResponse,
  type TwoFactorEnrollmentResponse,
  type TwoFactorSetupResponse,
} from '@passflow/core';
import { useContext, useEffect, useRef, useState } from 'react';
import { followParentAnswer } from '@/components/provider/passflow-provider';
import { PassflowContext } from '@/context';
import type { TwoFactorEndedType } from '@/types/two-factor-errors';
import {
  appRefusalMessageFrom,
  authRedirectErrorMessage,
  enrollmentFailureFrom,
  finishElsewhereMessage,
  finishElsewhereMessageFrom,
  invitationErrorMessageFrom,
  invitationLinkErrorMessage,
  serverErrorStatusFrom,
  twoFactorRateLimitedMessage,
  twoFactorSendFailedMessage,
  twoFactorSetupCodeChangedMessage,
  twoFactorSetupSavedNewCodeMessage,
  twoFactorSetupSavedSignInMessage,
  twoFactorSignInOverMessage,
  twoFactorTryAgainMessage,
  twoFactorWrongCodeMessage,
} from '@/utils/auth-error';
import { recoveryCodesShown } from '@/utils/recovery-codes-shown';
import { useIsomorphicLayoutEffect } from './use-isomorphic-layout-effect';
import { usePassflow } from './use-passflow';

/** Send taps on the email link screen: send, begin and challenge share 3 requests per 5 minutes on the server. */
export const TWO_FACTOR_LINK_MAX_SENDS = 3;

export type TwoFactorEnrollmentScreen =
  | { kind: 'loading' }
  | {
      kind: 'verify';
      notice?: string;
      digits?: number;
      deviceTrustAvailable?: boolean;
      /** The server's masked account name for this sign-in; absent when the server sends none. */
      accountHint?: string;
    }
  | { kind: 'email_link'; sent: boolean; sends: number; busy: boolean; error?: string }
  | {
      kind: 'direct';
      step: 'start' | 'code' | 'codes';
      data: TwoFactorSetupResponse | null;
      codes: string[];
      busy: boolean;
      error?: string;
      /** Shown on the code step until the next confirm. */
      notice?: string;
    }
  | { kind: 'unavailable' }
  /** `invitationRefused`: the next sign-in must go without the invitation. */
  | { kind: 'ended'; message: string; invitationRefused?: true }
  | { kind: 'read_failed' }
  | { kind: 'finished' };

export type UseTwoFactorEnrollmentProps = {
  /** The sign-in is finished, by the enrolment's verify or by `complete`. */
  onFinished?: () => void;
};

export type UseTwoFactorEnrollmentReturn = {
  screen: TwoFactorEnrollmentScreen;
  /** The state read's masked account name for this sign-in; absent until it is read, or when the server sends none. */
  accountHint?: string;
  /** Reads the state. It has no guard, so Try again and the `not_allowed` re-read work. */
  read: () => Promise<void>;
  sendLink: () => Promise<void>;
  begin: () => Promise<void>;
  confirm: (code: string) => Promise<void>;
  /** "I've saved these codes": lets the finished sign-in begin, or finishes it with the code that confirmed. */
  finish: () => Promise<void>;
  /** A form or a code send ended the sign-in. `message` is the text for a refused invitation. */
  end: (type: TwoFactorEndedType, message?: string) => void;
  /** A form finished the sign-in, and the server answered it with `answer`. */
  complete: (answer: unknown) => void;
};

const screenFor = ({
  enrollment,
  totp_digits: digits,
  device_trust_available: deviceTrustAvailable,
  account_hint: accountHint,
}: TwoFactorEnrollmentResponse): TwoFactorEnrollmentScreen => {
  switch (enrollment) {
    case 'verify':
      return { kind: 'verify', digits, deviceTrustAvailable, accountHint };
    case 'email_link':
      return { kind: 'email_link', sent: false, sends: 0, busy: false };
    case 'direct':
      return { kind: 'direct', step: 'start', data: null, codes: [], busy: false };
    case 'unavailable':
      return { kind: 'unavailable' };
    default:
      return { kind: 'read_failed' };
  }
};

/**
 * What the verify screen shows for a pending sign-in, as the server decides it. Nothing that spends budget runs on
 * mount: only the state is read, once, and the link send and begin wait for a tap.
 */
export const useTwoFactorEnrollment = ({ onFinished }: UseTwoFactorEnrollmentProps = {}): UseTwoFactorEnrollmentReturn => {
  const passflow = usePassflow();
  const state = useContext(PassflowContext)?.state;
  const isDiscovering = state?.isDiscoveringAppId ?? false;
  const [screen, setScreen] = useState<TwoFactorEnrollmentScreen>({ kind: 'loading' });

  const readOnMount = useRef(false);
  const notAllowedReread = useRef(false);
  const beganAgain = useRef(false);
  // The code that confirmed. An older server leaves the sign-in pending: the same code then goes to verify.
  const heldCode = useRef<string | null>(null);
  // Ends core's wait on the codes, and the sign-in finishes. In a cookie app the browser is signed in already, so leaving
  // the codes ends it too. Everywhere else, and after a sign-out, it is dropped: nobody is signed in then. For a sign-in
  // that failed already, it says that the setup is saved.
  const endWait = useRef<(() => void) | null>(null);
  const takeWait = () => {
    const end = endWait.current;
    endWait.current = null;
    recoveryCodesShown.current = false;
    return end;
  };
  // The user left the codes. After Continue the flow can be gone too: an app may take it away on `SignIn`.
  const hasLeft = useRef(false);
  const mounted = useRef(false);
  // The state read's `device_trust_available`, for the code screen that follows an enrolment here.
  const deviceTrustAvailable = useRef<boolean | undefined>(undefined);
  // The state read's `account_hint`, for the same screen.
  const accountHint = useRef<string | undefined>(undefined);

  const updateDirect = (patch: Partial<Extract<TwoFactorEnrollmentScreen, { kind: 'direct' }>>) =>
    setScreen((current) => (current.kind === 'direct' ? { ...current, ...patch } : current));

  const endSignIn = () =>
    setScreen({
      kind: 'ended',
      message: heldCode.current === null ? twoFactorSignInOverMessage : twoFactorSetupSavedSignInMessage,
    });

  const endRefusedInvitation = (message: string) => setScreen({ kind: 'ended', message, invitationRefused: true });

  const handleFailure = (error: unknown, stay: (message: string) => void) => {
    const failure = enrollmentFailureFrom(error);
    const invitationMessage = invitationErrorMessageFrom(error);
    const elsewhereMessage = finishElsewhereMessageFrom(error);
    // With a held code the setup is saved, and that text comes first.
    if (elsewhereMessage !== null && heldCode.current === null) {
      setScreen({ kind: 'ended', message: elsewhereMessage });
    } else if (failure === 'over') {
      endSignIn();
    } else if (failure === 'rate_limited') {
      setScreen({ kind: 'ended', message: twoFactorRateLimitedMessage });
    } else if (failure === 'unavailable') {
      setScreen({ kind: 'unavailable' });
    } else if (failure === 'not_allowed' && !notAllowedReread.current) {
      notAllowedReread.current = true;
      void read();
    } else if (failure === 'send_failed') {
      stay(twoFactorSendFailedMessage);
    } else if (invitationMessage !== null) {
      endRefusedInvitation(invitationMessage);
    } else {
      stay(appRefusalMessageFrom(error) ?? twoFactorTryAgainMessage);
    }
  };

  const read = async () => {
    setScreen({ kind: 'loading' });
    try {
      const response = await passflow.getTwoFactorEnrollment();
      deviceTrustAvailable.current = response.device_trust_available;
      accountHint.current = response.account_hint;
      setScreen(screenFor(response));
    } catch (error) {
      if (serverErrorStatusFrom(error) === 401) endSignIn();
      else handleFailure(error, () => setScreen({ kind: 'read_failed' }));
    }
  };

  useEffect(() => {
    if (isDiscovering || readOnMount.current) return;
    readOnMount.current = true;
    if (passflow.isTwoFactorVerificationRequired()) void read();
    else setScreen({ kind: 'verify' });
  }, [isDiscovering, passflow]);

  // A layout effect: the page the user leaves for must not find the codes still shown.
  useIsomorphicLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const isSignedIn = recoveryCodesShown.current;
      const end = takeWait();
      if (isSignedIn && end) {
        hasLeft.current = true;
        end();
      }
    };
  }, []);

  useEffect(() => {
    const subscriber = {
      onAuthChange: () => {
        if (takeWait()) endSignIn();
      },
    };
    passflow.subscribe(subscriber, [PassflowEvent.SignOut]);
    return () => passflow.unsubscribe(subscriber);
  }, [passflow]);

  const sendLink = async () => {
    if (screen.kind !== 'email_link' || screen.busy || screen.sends >= TWO_FACTOR_LINK_MAX_SENDS) return;
    const { sent } = screen;
    const sends = screen.sends + 1;
    const stay = (error: string) => setScreen({ kind: 'email_link', sent, sends, busy: false, error });

    setScreen({ kind: 'email_link', sent, sends, busy: true });
    try {
      const { email_sent: emailSent } = await passflow.sendTwoFactorSetupLink();
      if (emailSent) setScreen({ kind: 'email_link', sent: true, sends, busy: false });
      else stay(twoFactorSendFailedMessage);
    } catch (error) {
      handleFailure(error, stay);
    }
  };

  const beginEnrollment = async (notice?: string) => {
    updateDirect({ busy: true, error: undefined });
    try {
      const data = await passflow.beginTwoFactorEnrollment();
      updateDirect({ step: 'code', data, busy: false, notice });
    } catch (error) {
      handleFailure(error, (message) => updateDirect({ busy: false, error: message }));
    }
  };

  const confirm = async (code: string) => {
    updateDirect({ busy: true, error: undefined, notice: undefined });
    let codesShown = false;
    const showCodes = (codes: string[]) => {
      codesShown = true;
      heldCode.current = code;
      updateDirect({ step: 'codes', codes, busy: false });
    };
    // Core tells of the saved setup before it finishes the sign-in, which can fail before `beforeSignIn`.
    let saved: string[] | undefined;
    const subscriber: PassflowSubscriber = {
      onAuthChange: (_event, payload) => {
        saved = [...(payload as { recoveryCodes: string[] }).recoveryCodes];
      },
    };
    passflow.subscribe(subscriber, [PassflowEvent.TwoFactorEnabled]);
    let answer: TwoFactorEnrollmentConfirmResponse;
    try {
      answer = await passflow.confirmTwoFactorEnrollment(code, {
        completeLogin: true,
        beforeSignIn: ({ recovery_codes: codes }) => {
          const isCookieApp = !passflow.hostedSession && passflow.getDeliveryMode() === TokenDeliveryMode.Cookie;
          // The user left during the request: a cookie app goes on as after an answer with no codes.
          if (!mounted.current && isCookieApp) return;
          showCodes(codes);
          return new Promise<void>((resolve) => {
            if (!mounted.current) return;
            endWait.current = resolve;
            recoveryCodesShown.current = isCookieApp;
          });
        },
      });
      heldCode.current = code;
    } catch (error) {
      // The code is spent and the setup is saved: there is nothing to try again here.
      if (codesShown) {
        endSignIn();
        return;
      }
      if (saved) {
        showCodes(saved);
        if (saved.length > 0) endWait.current = endSignIn;
        else endSignIn();
        return;
      }
      const failure = enrollmentFailureFrom(error);
      if (failure === 'wrong_code') {
        updateDirect({ busy: false, error: twoFactorWrongCodeMessage });
      } else if (failure === 'setup_incomplete' && !beganAgain.current) {
        beganAgain.current = true;
        await beginEnrollment(twoFactorSetupCodeChangedMessage);
      } else {
        handleFailure(error, (message) => updateDirect({ busy: false, error: message }));
      }
      return;
    } finally {
      passflow.unsubscribe(subscriber);
    }
    // The user went elsewhere from the codes and stays there.
    if (hasLeft.current) return;
    if (answer.login_completed) {
      complete(answer);
      return;
    }
    // An older server, or a setup that ended elsewhere: the sign-in is still pending. The answer may carry no codes.
    const codes = answer.recovery_codes ?? [];
    if (codes.length > 0) showCodes(codes);
    else await verifyHeldCode(code, screen.kind === 'direct' ? screen.data?.totp_digits : undefined);
  };

  // The page's address need not name the OIDC parent, as after an emailed link, so the answer is followed from here.
  const complete = (answer: unknown) => {
    const parentAnswer = followParentAnswer(answer, state?.appId);
    if (parentAnswer === 'refused') {
      setScreen({ kind: 'ended', message: authRedirectErrorMessage });
      return;
    }
    setScreen({ kind: 'finished' });
    if (parentAnswer === 'none') onFinished?.();
  };

  const finish = async () => {
    if (screen.kind !== 'direct' || screen.busy || heldCode.current === null) return;
    const end = takeWait();
    if (end) {
      updateDirect({ busy: true, error: undefined });
      end();
      return;
    }
    await verifyHeldCode(heldCode.current, screen.data?.totp_digits);
  };

  const verifyHeldCode = async (code: string, digits?: number) => {
    updateDirect({ busy: true, error: undefined });
    try {
      complete(await passflow.verifyTwoFactor(code));
    } catch (error) {
      // An older server has spent the held code at the confirm: a common case, so it gets its own screen.
      if (enrollmentFailureFrom(error) === 'wrong_code') {
        setScreen({
          kind: 'verify',
          notice: twoFactorSetupSavedNewCodeMessage,
          digits,
          deviceTrustAvailable: deviceTrustAvailable.current,
          accountHint: accountHint.current,
        });
      } else {
        handleFailure(error, (message) => updateDirect({ busy: false, error: message }));
      }
    }
  };

  const end = (type: TwoFactorEndedType, message = invitationLinkErrorMessage) => {
    if (type === 'rate_limited') setScreen({ kind: 'ended', message: twoFactorRateLimitedMessage });
    else if (type === 'invitation_refused') endRefusedInvitation(message);
    else if (message === finishElsewhereMessage) setScreen({ kind: 'ended', message });
    else endSignIn();
  };

  return {
    screen,
    accountHint: accountHint.current,
    read,
    sendLink,
    begin: () => beginEnrollment(),
    confirm,
    finish,
    end,
    complete,
  };
};
