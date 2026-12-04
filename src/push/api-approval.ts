import type { Passflow } from '@passflow/core';
import { type DeviceProofSigner, pushChallenge } from './core-bridge';
import { type PushHttpAnswer, pushErrorId, pushRequest } from './transport';

const INFO_PATH = '/auth/push/approval/info';
const DECIDE_PATH = '/auth/push/approval/decide';

const EXPIRED_ID = 'error.2fa.push.expired';
const DECIDED_ID = 'error.2fa.push.decided';
const NUMBER_INVALID_ID = 'error.2fa.push.number.invalid';
const KEY_REUSED_ID = 'error.device.key.reused';
const PROOF_INVALID_ID = 'error.device.proof.invalid';
const DEVICE_ID_REQUIRED_ID = 'error.device.id.required';
const DEVICE_KEY_REQUIRED_ID = 'error.device.key.required';
const NOT_CONFIGURED_ID = 'error.2fa.push.not_configured';

/** Answers that mean this browser has no key the server accepts for the request. */
const CANNOT_APPROVE_IDS: ReadonlySet<string> = new Set([
  KEY_REUSED_ID,
  PROOF_INVALID_ID,
  DEVICE_ID_REQUIRED_ID,
  DEVICE_KEY_REQUIRED_ID,
]);

export type PushApprovalState = 'pending' | 'approved' | 'denied' | 'expired';

/** What a pending push approval asks, as the approving browser shows it. */
export type PushApprovalInfo = {
  state: PushApprovalState;
  appName: string;
  /** ISO time. */
  requestedAt: string;
  /** ISO time. */
  expiresAt: string;
  browser: string;
  os: string;
  /** Where the sign-in came from, such as "Lisbon, Portugal". */
  location: string | null;
  ip: string;
  attemptsLeft: number;
};

export type PushApprovalFailure =
  /** 410: the request is not live, or a newer one replaced it. */
  | { kind: 'expired' }
  /** 409: the request was already answered, with its state when the server names it. */
  | { kind: 'decided'; state?: 'approved' | 'denied' }
  /** No proof from this browser, or the server refused the device or its proof. */
  | { kind: 'cannot-approve' }
  | { kind: 'rate-limited' }
  /** 501 or 503. */
  | { kind: 'unavailable' }
  /** Network failure or any other answer. */
  | { kind: 'failed' };

export type PushApprovalInfoResult = { kind: 'info'; info: PushApprovalInfo } | PushApprovalFailure;

export type PushApprovalDecideResult =
  | { kind: 'answered'; state: 'approved' | 'denied' }
  /** 401: the typed number is not the one on the sign-in screen. At 0 tries left the request has ended. */
  | { kind: 'wrong-number'; attemptsLeft: number }
  | PushApprovalFailure;

export type PushApprovalDecision = { approve: true; number: string } | { approve: false };

const APPROVAL_STATES: ReadonlySet<string> = new Set(['pending', 'approved', 'denied', 'expired']);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The location as one line: the server sends a string; an object with city and country is read too. */
const locationText = (value: unknown): string | null => {
  if (typeof value === 'string') return value.trim() || null;
  if (!value || typeof value !== 'object') return null;
  const { city, country } = value as Record<string, unknown>;
  return [text(city), text(country)].filter(Boolean).join(', ') || null;
};

const decidedState = (value: unknown): 'approved' | 'denied' | undefined =>
  value === 'approved' || value === 'denied' ? value : undefined;

/** The failure an error answer means, shared by both routes. */
const failureOf = (answer: PushHttpAnswer): PushApprovalFailure => {
  const id = pushErrorId(answer);
  if (answer.status === 0) return { kind: 'failed' };
  if (answer.status === 410 || id === EXPIRED_ID) return { kind: 'expired' };
  if (id === DECIDED_ID) {
    const state = decidedState(answer.body.state);
    return state ? { kind: 'decided', state } : { kind: 'decided' };
  }
  if (id && CANNOT_APPROVE_IDS.has(id)) return { kind: 'cannot-approve' };
  if (answer.status === 429) return { kind: 'rate-limited' };
  if (answer.status === 501 || answer.status === 503 || id === NOT_CONFIGURED_ID) return { kind: 'unavailable' };
  return { kind: 'failed' };
};

const infoOf = (body: Record<string, unknown>): PushApprovalInfo | null => {
  const state = body.state;
  if (typeof state !== 'string' || !APPROVAL_STATES.has(state)) return null;
  return {
    state: state as PushApprovalState,
    appName: text(body.app_name),
    requestedAt: text(body.requested_at),
    expiresAt: text(body.expires_at),
    browser: text(body.browser),
    os: text(body.os),
    location: locationText(body.location),
    ip: text(body.ip),
    attemptsLeft: typeof body.attempts_left === 'number' ? body.attempts_left : 0,
  };
};

/**
 * Reads the push approval `challengeId` asks this browser about. The browser proves itself with a `push_info` proof;
 * without one no request is sent and the answer is `cannot-approve`.
 */
export const approvalInfo = async (
  passflow: Passflow,
  challengeId: string,
  sign: DeviceProofSigner,
): Promise<PushApprovalInfoResult> => {
  const proof = await sign('push_info', await pushChallenge(challengeId));
  if (!proof) return { kind: 'cannot-approve' };

  const answer = await pushRequest(passflow, 'POST', INFO_PATH, { challenge_id: challengeId, proof });
  if (answer.status !== 200) return failureOf(answer);
  const info = infoOf(answer.body);
  return info ? { kind: 'info', info } : { kind: 'failed' };
};

/**
 * Approves `challengeId` with the number the user typed, or refuses it. Approval signs a `push_approve` proof over the
 * request and the number, refusal a `push_deny` proof over the request; without a proof no request is sent.
 */
export const approvalDecide = async (
  passflow: Passflow,
  challengeId: string,
  decision: PushApprovalDecision,
  sign: DeviceProofSigner,
): Promise<PushApprovalDecideResult> => {
  const proof = decision.approve
    ? await sign('push_approve', await pushChallenge(challengeId, decision.number))
    : await sign('push_deny', await pushChallenge(challengeId));
  if (!proof) return { kind: 'cannot-approve' };

  const body = decision.approve
    ? { challenge_id: challengeId, decision: 'approve', number: decision.number, proof }
    : { challenge_id: challengeId, decision: 'deny', proof };
  const answer = await pushRequest(passflow, 'POST', DECIDE_PATH, body);

  if (answer.status === 200) {
    const state = decidedState(answer.body.state);
    return state ? { kind: 'answered', state } : { kind: 'failed' };
  }
  if (pushErrorId(answer) === NUMBER_INVALID_ID) {
    const left = answer.body.attempts_left;
    return { kind: 'wrong-number', attemptsLeft: typeof left === 'number' ? Math.max(0, left) : 0 };
  }
  return failureOf(answer);
};
