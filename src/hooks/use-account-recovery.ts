import type {
  AccountRecoveryCodeSent,
  AccountRecoveryIdentifier,
  AccountRecoveryProof,
  AccountRecoveryResult,
  AccountRecoverySecondFactor,
  AccountRecoverySecondProof,
  AccountRecoveryStep,
} from '@passflow/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  type AccountRecoveryFailure,
  accountRecoveryFailureFrom,
  hasNoAnswer,
  passkeyRefusedMessage,
} from '@/utils/account-recovery-error';
import { withoutSpaces } from '@/utils/recovery-code';
import { usePassflow } from './use-passflow';

/** Whose login is recovered. Only an administrator's link names a user id. */
export type AccountRecoveryWho = AccountRecoveryIdentifier | { user_id: string };

export type AccountRecoveryPhase =
  | { kind: 'who' }
  | { kind: 'how' }
  | { kind: 'email-code'; recoveryId: string; codeLength: number; minutes: number }
  | { kind: 'recovery-code' }
  /** `token` is the one of the administrator's link. */
  | { kind: 'token'; token?: string }
  /** An administrator was asked. */
  | { kind: 'asked' }
  | { kind: 'second-factor'; factors: AccountRecoverySecondFactor[] }
  | {
      kind: 'second-factor-code';
      factors: AccountRecoverySecondFactor[];
      factor: AccountRecoverySecondFactor;
      sent?: AccountRecoveryCodeSent;
    }
  /** `no-factor`: a second factor is owed and none can be answered. `no-login`: no new login can be set up. */
  | { kind: 'admin-only'; reason: 'no-factor' | 'no-login' }
  | { kind: 'set-up'; methods: ('passkey' | 'password')[]; minutes: number }
  | { kind: 'password' }
  | { kind: 'done'; result: AccountRecoveryResult; hadAuthenticator: boolean }
  /** `finishUnknown`: a request to save the new login got no answer, so it may be saved. */
  | { kind: 'ended'; finishUnknown: boolean }
  /** The new login is saved, but an old one may still work. */
  | { kind: 'incomplete' };

export type UseAccountRecoveryOptions = {
  /** Default: this page's host name. */
  relyingPartyId?: string;
  /** The administrator's link, read once when the hook mounts. */
  link?: { token: string; userId?: string };
};

export type UseAccountRecoveryResult = {
  phase: AccountRecoveryPhase;
  who: AccountRecoveryWho | null;
  /** The new login that is saved, or may be: that request got no answer. */
  newLogin: 'passkey' | 'password' | null;
  /** The call in flight. `send` is a second-factor code or a resend. */
  busy: 'check' | 'send' | 'passkey' | null;
  error: string | null;
  identify: (who: AccountRecoveryIdentifier) => void;
  chooseProof: (proof: 'email_code' | 'recovery_code' | 'admin_request' | 'admin_token') => Promise<void>;
  resendEmailCode: () => Promise<void>;
  submitProof: (code: string) => Promise<void>;
  chooseFactor: (factor: AccountRecoverySecondFactor) => Promise<void>;
  resendFactorCode: () => Promise<void>;
  submitFactor: (code: string) => Promise<void>;
  askAdmin: () => Promise<void>;
  createPasskey: () => Promise<void>;
  openPassword: () => void;
  setPassword: (password: string) => Promise<void>;
  back: () => void;
  /** Forgets the recovery and shows the first step. */
  startAgain: () => void;
  /** Forgets the recovery and keeps the step, for a page that is about to close. An unmount does the same. */
  cancel: () => void;
};

type SetUpPhase = Extract<AccountRecoveryPhase, { kind: 'set-up' }>;

const minutesIn = (seconds: number): number => Math.max(1, Math.floor(seconds / 60));

/** A user id comes only with an administrator's link, and only a token takes it. */
const identifierOf = (who: AccountRecoveryWho | null): AccountRecoveryIdentifier | null =>
  who === null || 'user_id' in who ? null : who;

const openingPhase = (link: UseAccountRecoveryOptions['link']): AccountRecoveryPhase =>
  link?.userId ? { kind: 'token', token: link.token } : { kind: 'who' };

/** The steps of an account recovery. It logs nobody in: at the end the person logs in with the new login. */
export const useAccountRecovery = ({ relyingPartyId, link }: UseAccountRecoveryOptions = {}): UseAccountRecoveryResult => {
  const passflow = usePassflow();
  const [phase, setPhase] = useState<AccountRecoveryPhase>(() => openingPhase(link));
  const [who, setWho] = useState<AccountRecoveryWho | null>(() => (link?.userId ? { user_id: link.userId } : null));
  const [newLogin, setNewLogin] = useState<UseAccountRecoveryResult['newLogin']>(null);
  const [busy, setBusy] = useState<UseAccountRecoveryResult['busy']>(null);
  const [error, setError] = useState<string | null>(null);

  const linkToken = useRef(link?.token);
  /** What the first step was asked for. */
  const afterWho = useRef<'how' | 'token' | 'ask-admin'>(link && !link.userId ? 'token' : 'how');
  const setUpPhase = useRef<SetUpPhase | null>(null);
  const hadAuthenticator = useRef(false);
  const finishUnknown = useRef(false);
  const inFlight = useRef(false);
  /** Counts the cancelled recoveries: an answer to an older one is ignored. */
  const round = useRef(0);

  const cancel = useCallback(() => {
    round.current += 1;
    inFlight.current = false;
    setBusy(null);
    passflow.recovery.cancel();
  }, [passflow]);

  useEffect(() => cancel, [cancel]);

  const fail = (failure: AccountRecoveryFailure) => {
    if (failure.kind === 'message') setError(failure.text);
    else setPhase(failure.kind === 'ended' ? { kind: 'ended', finishUnknown: finishUnknown.current } : failure);
  };

  const call = async <T>(
    kind: NonNullable<UseAccountRecoveryResult['busy']>,
    request: () => Promise<T>,
    onAnswer: (answer: T) => void,
    onError: (error: unknown) => void = (e) => fail(accountRecoveryFailureFrom(e)),
  ): Promise<void> => {
    if (inFlight.current) return;
    const own = round.current;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    const settle = (handle: () => void) => {
      if (round.current !== own) return;
      inFlight.current = false;
      setBusy(null);
      handle();
    };
    await request().then(
      (answer) => settle(() => onAnswer(answer)),
      (e: unknown) => settle(() => onError(e)),
    );
  };

  const goOn = (step: AccountRecoveryStep) => {
    if (step.next === 'admin') {
      setPhase({ kind: 'admin-only', reason: 'no-login' });
    } else if (step.next === 'set_up') {
      setUpPhase.current = { kind: 'set-up', methods: step.set_up, minutes: minutesIn(step.expires_in) };
      setPhase(setUpPhase.current);
    } else if (step.second_factors.length === 0) {
      setPhase({ kind: 'admin-only', reason: 'no-factor' });
    } else {
      hadAuthenticator.current = step.second_factors.some(({ method }) => method === 'totp');
      setPhase({ kind: 'second-factor', factors: step.second_factors });
    }
  };

  const ask = (identifier: AccountRecoveryIdentifier) =>
    call(
      'check',
      () => passflow.recovery.requestAdmin(identifier),
      () => {
        afterWho.current = 'how';
        setPhase({ kind: 'asked' });
      },
    );

  const askAdmin = async () => {
    const identifier = identifierOf(who);
    if (identifier) return ask(identifier);
    afterWho.current = 'ask-admin';
    setError(null);
    setPhase({ kind: 'who' });
  };

  const identify = (identifier: AccountRecoveryIdentifier) => {
    if (inFlight.current) return;
    setError(null);
    setWho(identifier);
    if (afterWho.current === 'ask-admin') void ask(identifier);
    else setPhase(afterWho.current === 'token' ? { kind: 'token', token: linkToken.current } : { kind: 'how' });
  };

  const emailCode = async (kind: 'check' | 'send') => {
    const identifier = identifierOf(who);
    if (!identifier) return;
    await call(
      kind,
      () => passflow.recovery.start(identifier),
      ({ recovery_id, code_length, expires_in }) =>
        setPhase({ kind: 'email-code', recoveryId: recovery_id, codeLength: code_length, minutes: minutesIn(expires_in) }),
    );
  };

  const chooseProof: UseAccountRecoveryResult['chooseProof'] = async (proof) => {
    if (inFlight.current) return;
    setError(null);
    if (proof === 'email_code') await emailCode('check');
    else if (proof === 'admin_request') await askAdmin();
    else setPhase(proof === 'recovery_code' ? { kind: 'recovery-code' } : { kind: 'token', token: linkToken.current });
  };

  const submitProof = async (typed: string) => {
    const code = withoutSpaces(typed);
    const identifier = identifierOf(who);
    let proof: AccountRecoveryProof | undefined;
    if (phase.kind === 'email-code') proof = { method: 'email_code', recovery_id: phase.recoveryId, code };
    else if (phase.kind === 'recovery-code' && identifier) proof = { method: 'recovery_code', code, ...identifier };
    else if (phase.kind === 'token' && who) proof = { method: 'admin_token', code, ...who };
    const sent = proof;
    if (!sent) return;
    await call(
      'check',
      () => passflow.recovery.verify(sent),
      goOn,
      (e) => fail(accountRecoveryFailureFrom(e, sent.method === 'admin_token')),
    );
  };

  const sendFactorCode = async (factors: AccountRecoverySecondFactor[], factor: AccountRecoverySecondFactor) => {
    const { method } = factor;
    if (method !== 'sms_otp' && method !== 'email_otp') return;
    await call(
      'send',
      () => passflow.recovery.sendSecondFactor(method),
      (sent) => setPhase({ kind: 'second-factor-code', factors, factor, sent }),
    );
  };

  const chooseFactor = async (factor: AccountRecoverySecondFactor) => {
    if (phase.kind !== 'second-factor' || inFlight.current) return;
    setError(null);
    if (factor.method === 'sms_otp' || factor.method === 'email_otp') await sendFactorCode(phase.factors, factor);
    else setPhase({ kind: 'second-factor-code', factors: phase.factors, factor });
  };

  const resendFactorCode = async () => {
    if (phase.kind === 'second-factor-code') await sendFactorCode(phase.factors, phase.factor);
  };

  const submitFactor = async (typed: string) => {
    if (phase.kind !== 'second-factor-code') return;
    const code = withoutSpaces(typed);
    const { factor, sent } = phase;
    let proof: AccountRecoverySecondProof | undefined;
    if (factor.method === 'totp' || factor.method === 'recovery_code') proof = { method: factor.method, code };
    else if (sent) proof = { method: factor.method, code, challenge_id: sent.challenge_id };
    const given = proof;
    if (given) await call('check', () => passflow.recovery.verifySecondFactor(given), goOn);
  };

  const finish = (result: AccountRecoveryResult) => {
    setNewLogin(result.set_up);
    setPhase({ kind: 'done', result, hadAuthenticator: hadAuthenticator.current });
  };

  const failFinish = (e: unknown, login: 'passkey' | 'password') => {
    const failure = accountRecoveryFailureFrom(e);
    if (hasNoAnswer(e)) finishUnknown.current = true;
    if (hasNoAnswer(e) || failure.kind === 'incomplete') setNewLogin(login);
    fail(failure);
  };

  const createPasskey = () =>
    call(
      'passkey',
      () => passflow.recovery.addPasskey({ relyingPartyId }),
      finish,
      (e) => {
        const refused = passkeyRefusedMessage(e, setUpPhase.current?.methods.includes('password') ?? false);
        if (refused) setError(refused);
        else failFinish(e, 'passkey');
      },
    );

  const setPassword = (password: string) =>
    call(
      'check',
      () => passflow.recovery.setPassword(password),
      finish,
      (e) => failFinish(e, 'password'),
    );

  const openPassword = () => {
    if (inFlight.current) return;
    setError(null);
    setPhase({ kind: 'password' });
  };

  const back = () => {
    if (inFlight.current) return;
    setError(null);
    if (phase.kind === 'how') setPhase({ kind: 'who' });
    else if (phase.kind === 'email-code' || phase.kind === 'recovery-code' || phase.kind === 'token') {
      afterWho.current = 'how';
      setPhase({ kind: identifierOf(who) ? 'how' : 'who' });
    } else if (phase.kind === 'second-factor-code') setPhase({ kind: 'second-factor', factors: phase.factors });
    else if (phase.kind === 'password' && setUpPhase.current) setPhase(setUpPhase.current);
  };

  const startAgain = () => {
    cancel();
    linkToken.current = undefined;
    afterWho.current = 'how';
    setUpPhase.current = null;
    hadAuthenticator.current = false;
    finishUnknown.current = false;
    setWho(null);
    setNewLogin(null);
    setError(null);
    setPhase({ kind: 'who' });
  };

  return {
    phase,
    who,
    newLogin,
    busy,
    error,
    identify,
    chooseProof,
    resendEmailCode: () => emailCode('send'),
    submitProof,
    chooseFactor,
    resendFactorCode,
    submitFactor,
    askAdmin,
    createPasskey,
    openPassword,
    setPassword,
    back,
    startAgain,
    cancel,
  };
};
