import {
  ANTI_BOT_FAILED_ERROR_ID,
  ANTI_BOT_PROVIDER_FAILED_ERROR_ID,
  ANTI_BOT_PROVIDER_MISSING_ERROR_ID,
  ANTI_BOT_REQUIRED_ERROR_ID,
  ANTI_BOT_SOLVE_FAILED_ERROR_ID,
  ANTI_BOT_UNAVAILABLE_ERROR_ID,
  COMPANY_LOGIN_REQUIRED_ERROR_ID,
  PassflowSendLimitError,
  PassflowSmsQuotaExceededError,
  SERVICE_UNAVAILABLE_ERROR_ID,
  SERVICE_UNAVAILABLE_MESSAGE,
  SIGN_IN_REFUSED_ERROR_ID,
  SSO_CONNECTION_REQUIRED_ERROR_ID,
  SSO_EMAIL_TAKEN_ERROR_ID,
} from '@passflow/core';
import type { AuthFlow, AuthOperation, AuthUiError } from '@/types';

const AUTH_ERROR_COPY: Record<AuthFlow, Record<AuthOperation, AuthUiError>> = {
  'sign-in': {
    password: {
      message: "We couldn't sign you in. Check your details and try again.",
      scope: 'credentials',
    },
    passwordless: {
      message: "We couldn't start passwordless sign-in. Check your connection and try again.",
      scope: 'form',
    },
    passkey: {
      message: "We couldn't complete passkey sign-in. Try again or use another sign-in method.",
      scope: 'form',
    },
    'security-key': {
      message: "We couldn't complete security key sign-in. Try again or use another sign-in method.",
      scope: 'form',
    },
    'google-native': {
      message: "We couldn't sign you in with Google. Try again or use another sign-in method.",
      scope: 'form',
    },
  },
  'sign-up': {
    password: {
      message: "We couldn't create your account. Check the information you entered and try again.",
      scope: 'form',
    },
    passwordless: {
      message: "We couldn't start passwordless registration. Check your connection and try again.",
      scope: 'form',
    },
    passkey: {
      message: "We couldn't create your account with a passkey. Try again or choose another method.",
      scope: 'form',
    },
    'security-key': {
      message: "We couldn't create your account with a security key. Try again or choose another method.",
      scope: 'form',
    },
    'google-native': {
      message: "We couldn't sign you in with Google. Try again or use another sign-in method.",
      scope: 'form',
    },
  },
};

export const authRedirectErrorMessage =
  "We couldn't continue this authentication request. Return to the service and try again.";

export const verificationLinkErrorMessage =
  'This verification link is invalid or incomplete. Request a new link or code and try again.';

export const invitationLinkErrorMessage = 'This invitation link is invalid or has expired.';

const openInvitationAgainMessage = 'To join, open your invitation link again.';

/** A redirect sign-in that started from an invitation came back with an error that says nothing about the invitation. */
export const invitationNotJoinedMessage = `The sign-in was not completed, so you haven't joined yet. ${openInvitationAgainMessage}`;

export const verificationRequestErrorMessage =
  'This verification request is no longer available. Start again to request a new link or code.';

/** The server refuses a sign-in until the password is changed; only the emailed reset flow can continue. */
export const passwordChangeRequiredErrorId = 'error.api.password.change.required';

/** The server refuses a password sign-in because several accounts share the email and none confirmed it; the email link or a password reset, which both confirm it, can continue. */
export const emailSharedUnverifiedErrorId = 'error.api.login.email_shared_unverified';
/** For an app with no email link, where the server's own message would name one. */
export const emailSharedUnverifiedResetMessage =
  'More than one account uses this email address. Choose Forgot password to confirm it is yours.';

/** A signed-in person with an unverified email accepts an invitation. */
export const inviteEmailUnverifiedErrorId = 'error.api.invite.email.unverified';

/** The server refused a request over its limit, before it read it. */
const rateLimitedErrorId = 'error.api.rate_limited';
const rateLimitedMessage = 'Too many requests. Try again later.';

/** The app creates accounts for invited people only, and this request carried no invitation. */
const invitationOnlyErrorId = 'error.app.registration.by.invitation.only';
export const invitationOnlyMessage = 'You need an invitation to create an account here.';

const companyLoginRequiredMessage = 'To use this email address, log in through your company.';
export const companyOfferMessage = 'You can log in through your company.';
export const companyOfferBeforeCodeMessage = `${companyOfferMessage} To get a code or a link instead, press that button again.`;

export const invalidEmailErrorId = 'error.api.request.body.email.invalid';
export const checksUnavailableErrorId = 'error.rate_limit.unavailable';
/** The errors that stop a form when it asks about the company login of an address. */
export const companyAskErrors = {
  'invalid-email': { message: 'Invalid email', scope: 'identity' },
  unavailable: { message: 'Sign-in checks are temporarily unavailable. Try again later.', scope: 'form' },
} satisfies Record<string, AuthUiError>;

/** The `reason` value that sends a user whose password must change to forgot-password. */
export const passwordChangeRequiredReason = 'password_change_required';

/** Shown on forgot-password for that reason. Fixed SDK copy: text from the URL is never displayed. */
export const passwordChangeRequiredMessage =
  'You must change your password before you can sign in. Reset your password to continue.';

export const authErrorFor = (flow: AuthFlow, operation: AuthOperation): AuthUiError => AUTH_ERROR_COPY[flow][operation];

const SSO_NOT_FINISHED = 'The sign-in was not finished. Start it again.';

/**
 * Server error ids whose `message` is written for the end user (localized, no operator detail) and may be shown as
 * is when it comes in an API answer. Every other id keeps the SDK's fixed copy, so server text that was not meant for a
 * sign-in screen never reaches one. `error.not.found` is deliberately absent: it is a generic id across the API (its
 * text can name a missing user).
 *
 * Beside each id is the text for the same error in the address after a redirect, where anyone can write the message.
 */
const REDIRECT_ERROR_COPY: ReadonlyMap<string, string> = new Map([
  ['error.registration.email.domain_not_allowed', "Your email domain can't be used to sign up here."],
  ['error.registration.email.required', 'An email address is required to sign up.'],
  [
    'error.registration.email.not_verified_by_provider',
    'Your login provider did not confirm this email address. Sign up with your email address or use another login method.',
  ],
  ['error.invite.email.domain_not_allowed', "Your email domain can't be used for this invitation."],
  ['error.verification.code.rate_limited', 'Too many codes were requested. Wait a few minutes, then try again.'],
  [rateLimitedErrorId, rateLimitedMessage],
  ['error.passwordless.rate_limited', 'Too many codes or links were requested. Wait a few minutes, then try again.'],
  ['error.otp.incorrect', 'The code is wrong. Start again.'],
  ['error.otp.expired', 'The code or link has expired. Start again.'],
  ['error.otp.already.used', 'The code or link was already used. Start again.'],
  ['error.challenge.address.changed', 'Your address changed during the sign-in. Start again.'],
  ['error.challenge.app_mismatch', 'This sign-in belongs to another service. Start again from the service you want to use.'],
  ['error.email.verification.required', 'Verify your email address first, then sign in.'],
  ['error.registration.continuation.invalid', 'This registration link is invalid or has expired. Start again.'],
  ['error.api.federated.continue.used', 'This sign-in link was already used or has expired. Start again.'],
  ['error.api.plan.upgrade_required', 'Sign-in to this service is paused. Contact its administrator.'],
  // A refused SSO sign-in: the server names why, and a failure of its own comes with its generic text instead.
  ['error.sso.unavailable', "Your organization's sign-in is unavailable. Try again later."],
  ['error.sso.upstream_refused', "Your organization's sign-in refused the request. Contact your administrator."],
  ['error.sso.token_invalid', "We couldn't verify the answer from your organization's sign-in. Contact your administrator."],
  [
    'error.sso.email_not_verified',
    "Your organization's sign-in hasn't verified your email address. Contact your administrator.",
  ],
  ['error.sso.identity_mismatch', 'You signed in with a different account than expected. Sign in with the right one.'],
  [
    'error.sso.wrong_account',
    'You signed in at your identity provider with a different account than expected. Sign out there and try again.',
  ],
  [
    'error.sso.organization_account_required',
    "This Google account does not belong to an organization. Sign in with your company's Google account.",
  ],
  [
    'error.federated.email.merge.not.allowed',
    'You already have an account with this email address. Sign in with your email instead.',
  ],
  [
    'error.federated.email.belongs_to_connection',
    "An account with this email address signs in through your company. Use your company's sign-in.",
  ],
  [
    SSO_CONNECTION_REQUIRED_ERROR_ID,
    'This service signs its users in through its own identity provider. Sign in with it to continue.',
  ],
  [
    SSO_EMAIL_TAKEN_ERROR_ID,
    'An account with this email address exists, but it is not connected to this sign-in. Sign in as you did before, or ask your administrator to connect it.',
  ],
  [
    'error.sso.already_connected',
    'Your account is already connected to a different login of your organization. Contact your administrator.',
  ],
  ['error.sso.reauthentication_required', "Sign in again with your organization's account."],
  [COMPANY_LOGIN_REQUIRED_ERROR_ID, companyLoginRequiredMessage],
  ['error.sso.no_cookie', SSO_NOT_FINISHED],
  ['error.sso.continue_used', SSO_NOT_FINISHED],
  // A Google sign-in through the browser's picker that can only succeed when started again.
  ['error.federated.native.start_again', 'The Google sign-in was not finished. Start it again.'],
  [passwordChangeRequiredErrorId, passwordChangeRequiredMessage],
  [emailSharedUnverifiedErrorId, 'More than one account uses this email address. Sign in with a link sent to your email.'],
  // Attack protection refused the sign-in; the server's text says what to do next.
  [SIGN_IN_REFUSED_ERROR_ID, "We couldn't sign you in. Contact support."],
]);

export const SERVER_MESSAGE_ERROR_IDS: ReadonlySet<string> = new Set(REDIRECT_ERROR_COPY.keys());

/** Errors that opening the invitation again cannot change. */
const FINAL_FOR_INVITED_IDS: ReadonlySet<string> = new Set([
  'error.registration.email.domain_not_allowed',
  'error.invite.email.domain_not_allowed',
  'error.api.plan.upgrade_required',
  SIGN_IN_REFUSED_ERROR_ID,
]);

/** With 400 the invitation names no inviter and never works. With 500 the server could not read the inviter. */
export const inviteWithoutInviterErrorId = 'error.invalid.invite.token.bad.invitee';

/**
 * A refused invitation, in the address or in an API answer. Apart from the table above: the server's own text for these
 * is for operators, so the SDK's text is always shown.
 */
const INVITATION_COPY: ReadonlyMap<unknown, string> = new Map([
  [
    'error.api.invite.email.mismatch',
    'This invitation is for another email address. Open your invitation link again and use that address.',
  ],
  [
    inviteEmailUnverifiedErrorId,
    "Your email address isn't verified yet. To accept this invitation, switch accounts and log in again.",
  ],
  ['error.api.invite.archived', invitationLinkErrorMessage],
  ['error.api.invite.expired', 'This invitation has expired. Ask for a new one.'],
  [inviteWithoutInviterErrorId, invitationLinkErrorMessage],
  ['error.api.invite.user.already.has.role', 'You already belong to this workspace. Open the service and sign in there.'],
]);

export const loginGateRefusedMessage = "You don't have access to this app.";
export const hookDeniedMessage = 'This sign-in was refused.';

/** Refusals by the app's own rules, with our text for a refusal that came without one. */
const APP_REFUSAL_COPY: ReadonlyMap<unknown, string> = new Map([
  ['error.api.login_gate.refused', loginGateRefusedMessage],
  ['error.api.hook.denied', hookDeniedMessage],
]);

/** The text an admin of the app wrote for the refused person, or ours when there is none. `null` for any other error. */
export const appRefusalMessageFrom = (error: unknown): string | null => {
  const serverError = readServerError(error);
  const own = APP_REFUSAL_COPY.get(readField(serverError, 'id'));
  if (own === undefined) return null;
  const message = readField(serverError, 'message');
  return (typeof message === 'string' && message.trim()) || own;
};

/** The server sends these for any token: they mean the invitation only when the sign-in started from one. */
const TOKEN_ERROR_IDS: ReadonlySet<unknown> = new Set(['error.api.token.parse.error', 'error.token.invalid.error']);

export const isBrokenInvitation = (id: unknown, isInvited: boolean): boolean => isInvited && TOKEN_ERROR_IDS.has(id);

/** No sign-in can be finished on this page: the app is turned off, or the request belongs to another app. */
const FINISH_ELSEWHERE_IDS: ReadonlySet<unknown> = new Set(['error.app.inactive', 'error.app.parent.mismatch']);

export const finishElsewhereMessage = "This sign-in can't be finished here. Go back to the app and start again.";

/** {@link finishElsewhereMessage} when no sign-in can be finished on this page, else `null`. */
export const finishElsewhereMessageFrom = (error: unknown): string | null =>
  FINISH_ELSEWHERE_IDS.has(serverErrorIdFrom(error)) ? finishElsewhereMessage : null;

/** The app's settings refuse the request: only its administrator can help, so no retry is offered beside this. */
export const setupErrorMessage = 'This service is not set up correctly. Contact its administrator.';

const SETUP_ERROR_IDS: ReadonlySet<unknown> = new Set([
  'error.api.app.cookie.requires.pkce',
  'error.api.origin.not.allowed',
  // Core's own refusals of a hosted sign-in, which carry a `code` and no `id`.
  'COOKIE_DELIVERY_NOT_SUPPORTED',
  'CONFIDENTIAL_CLIENT',
  'SECURE_CONTEXT_REQUIRED',
  'APP_ID_MISSING',
]);

const readField = (value: unknown, field: string): unknown =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[field] : undefined;

/**
 * The `{ id, message, status }` body of a server error. Core converts most failures to a `PassflowError`, but it
 * rejects a 429 on a non-idempotent request (`POST /auth/validate`, `/auth/register`) with the raw axios error, whose
 * body sits at `response.data.error`; read that shape too so a rate limit is classified by its id like any other. A 429
 * whose body has no such object, as a proxy sends it, is a rate limit with the SDK's text.
 */
const readServerError = (error: unknown): unknown => {
  if (typeof readField(error, 'id') === 'string') return error;
  const response = readField(error, 'response');
  const status = readField(response, 'status');
  const body = readField(readField(response, 'data'), 'error');
  if (typeof body === 'object' && body !== null) return { status, ...body };
  return status === 429 ? { id: rateLimitedErrorId, message: rateLimitedMessage, status } : error;
};

/** {@link setupErrorMessage} when the error says the app is not set up for this page, else `null`. */
export const setupErrorMessageFrom = (error: unknown): string | null =>
  SETUP_ERROR_IDS.has(readField(readServerError(error), 'id')) || SETUP_ERROR_IDS.has(readField(error, 'code'))
    ? setupErrorMessage
    : null;

/** The SDK's text when the server refused the invitation, else `null`. A 5xx refuses nothing: the server could not read it. */
export const invitationErrorMessageFrom = (error: unknown): string | null =>
  Number(serverErrorStatusFrom(error)) >= 500 ? null : (INVITATION_COPY.get(serverErrorIdFrom(error)) ?? null);

/**
 * The server's own message for an allow-listed error id, trimmed; `null` for anything else. Duck-typed on
 * `{ id, message }`, so it reads a `PassflowError`, a raw axios rejection's body, or a plain object. A setup error
 * always gets its fixed text. A request that Passflow did not answer (no response, or a gateway 502/503/504 without a
 * Passflow body) carries core's service-unavailable id and always gets core's fixed message. A sign-up that needs
 * an invitation, a refused invitation, an address that needs its company login and a sign-in that can't be finished on
 * this page have the SDK's own copy, because the server's text is not written for the end user. A refusal by the app's
 * own rules always has a text, see {@link appRefusalMessageFrom}.
 */
export const serverMessageFor = (error: unknown): string | null => {
  const setupMessage = setupErrorMessageFrom(error);
  if (setupMessage !== null) return setupMessage;

  const serverError = readServerError(error);
  const id = readField(serverError, 'id');
  if (id === SERVICE_UNAVAILABLE_ERROR_ID) return SERVICE_UNAVAILABLE_MESSAGE;
  if (id === invitationOnlyErrorId) return invitationOnlyMessage;
  if (id === COMPANY_LOGIN_REQUIRED_ERROR_ID) return companyLoginRequiredMessage;
  const fixedMessage = invitationErrorMessageFrom(error) ?? finishElsewhereMessageFrom(error) ?? appRefusalMessageFrom(error);
  if (fixedMessage !== null) return fixedMessage;
  const message = readField(serverError, 'message');
  if (typeof id !== 'string' || !SERVER_MESSAGE_ERROR_IDS.has(id)) return null;
  if (typeof message !== 'string') return null;
  const trimmed = message.trim();
  return trimmed === '' ? null : trimmed;
};

/** Shown for every failed anti-bot check, whichever side refused it. */
export const antiBotErrorMessage = 'We could not confirm you are human. Try again.';

/** The ids of a failed anti-bot check: the server's refusals and core's own provider and solve failures. */
export const ANTI_BOT_ERROR_IDS: ReadonlySet<string> = new Set([
  ANTI_BOT_REQUIRED_ERROR_ID,
  ANTI_BOT_FAILED_ERROR_ID,
  ANTI_BOT_UNAVAILABLE_ERROR_ID,
  ANTI_BOT_PROVIDER_MISSING_ERROR_ID,
  ANTI_BOT_PROVIDER_FAILED_ERROR_ID,
  ANTI_BOT_SOLVE_FAILED_ERROR_ID,
]);

/**
 * {@link antiBotErrorMessage} when the error is a failed anti-bot check, else `null`. An unavailable check means the
 * server or the vendor is down, not that the user failed it, so it gets core's service-unavailable copy.
 */
export const antiBotErrorMessageFrom = (error: unknown): string | null => {
  const id = readField(readServerError(error), 'id');
  if (id === ANTI_BOT_UNAVAILABLE_ERROR_ID) return SERVICE_UNAVAILABLE_MESSAGE;
  return typeof id === 'string' && ANTI_BOT_ERROR_IDS.has(id) ? antiBotErrorMessage : null;
};

/** A parent challenge the server refused: the request is over, and each id says why. */
const REFUSED_PARENT_LEADS = {
  'error.auth.flow.parent.expired': 'This sign-in request has expired.',
  'error.auth.flow.parent.not.found': "We couldn't find this sign-in request.",
  'error.auth.flow.parent.completed': 'This sign-in request was already completed.',
} as const;

export type RefusedParentId = keyof typeof REFUSED_PARENT_LEADS;

export const isRefusedParentId = (id: unknown): id is RefusedParentId =>
  typeof id === 'string' && Object.keys(REFUSED_PARENT_LEADS).includes(id);

/** The text of the page that stands in for the form of a request that is over. `canReturn`: its button leads to the app. */
export const requestOverMessage = (id: RefusedParentId, canReturn: boolean): string =>
  `${REFUSED_PARENT_LEADS[id]} ${
    canReturn ? 'Go back to the service to sign in.' : 'Start again, or go back to the service and sign in there.'
  }`;

/** The server names the field that belongs to another account. */
const ACCOUNT_EXISTS_FIELDS: ReadonlyMap<unknown, string> = new Map([
  ['error.api.email.taken', 'this email'],
  ['error.api.phone.taken', 'this phone number'],
  ['error.api.username.taken', 'this username'],
  ['error.api.username_phone_email.taken', 'these details'],
]);

/** A passkey or security key sign-up refused because the account exists. The id does not say which field matched. */
const alreadyRegisteredErrorId = 'error.passkey.user.id.is.already.registered';

const sentFieldName = (sent: unknown): string => {
  if (readField(sent, 'email')) return 'this email';
  if (readField(sent, 'username')) return 'this username';
  return readField(sent, 'phone') ? 'this phone number' : 'these details';
};

/** The error of a sign-up refused because the account exists, else `null`. `sent`: the payload of the refused request. */
export const accountExistsErrorFrom = (error: unknown, sent?: unknown): AuthUiError | null => {
  const id = readField(readServerError(error), 'id');
  const field = id === alreadyRegisteredErrorId ? sentFieldName(sent) : ACCOUNT_EXISTS_FIELDS.get(id);
  if (field === undefined) return null;
  return { message: `An account with ${field} already exists.`, scope: 'form', signInInstead: true };
};

/**
 * The error of a request refused because the address needs its company login, or because the sign-in request takes only
 * the connection that the answer names, else `null`.
 */
export const companyLoginErrorFrom = (error: unknown): AuthUiError | null => {
  const serverError = readServerError(error);
  const id = readField(serverError, 'id');
  const connectionId = readField(serverError, 'connection_id');
  const named = typeof connectionId === 'string' && connectionId ? { connectionId } : null;
  if (id !== COMPANY_LOGIN_REQUIRED_ERROR_ID && !(id === SSO_CONNECTION_REQUIRED_ERROR_ID && named)) return null;
  const message = serverMessageFor(error);
  return message === null ? null : { message, scope: 'form', ...named };
};

/** A passkey sign-up refused because the typed email address is invalid: trying the passkey again cannot help. */
const PASSKEY_SIGN_UP_EMAIL_COPY: ReadonlyMap<unknown, string> = new Map([
  [invalidEmailErrorId, AUTH_ERROR_COPY['sign-up'].password.message],
]);

/**
 * A hook's display error: the anti-bot message, a refused parent's copy, the copy for an invalid email address at a
 * passkey sign-up, the SDK's copy for a refused invitation, the server's message for an allow-listed id, the shared
 * text for a 5xx, else the operation's fixed copy. `isInvited`: the refused request carried an invitation.
 */
export const authErrorFrom = (error: unknown, flow: AuthFlow, operation: AuthOperation, isInvited = false): AuthUiError => {
  const antiBotMessage = antiBotErrorMessageFrom(error);
  if (antiBotMessage !== null) return { message: antiBotMessage, scope: 'form' };

  const id = readField(readServerError(error), 'id');
  if (isBrokenInvitation(id, isInvited)) return { message: invitationLinkErrorMessage, scope: 'form' };

  if (isRefusedParentId(id)) return { message: `${REFUSED_PARENT_LEADS[id]} Start again.`, scope: 'form', startAgain: true };

  const refusedEmail = flow === 'sign-up' && operation === 'passkey' ? PASSKEY_SIGN_UP_EMAIL_COPY.get(id) : undefined;
  if (refusedEmail !== undefined) return { message: refusedEmail, scope: 'form' };

  const companyLogin = companyLoginErrorFrom(error);
  if (companyLogin !== null) return companyLogin;

  const message = serverMessageFor(error) ?? serverFailureMessageFrom(error);
  return message === null ? authErrorFor(flow, operation) : { message, scope: 'form' };
};

/**
 * The message for a federated redirect that came back as `?error=<id>`: the fixed text of a known id, else the generic
 * redirect copy. Never the address's own `message`: a crafted link could put any words on the page. `isInvited`: the
 * sign-in started from an invitation.
 */
export const authRedirectErrorFrom = (error: string, isInvited = false): string => {
  const own = REDIRECT_ERROR_COPY.get(error);
  if (own && isInvited && !FINAL_FOR_INVITED_IDS.has(error)) return `${own} ${openInvitationAgainMessage}`;
  const known = serverMessageFor({ id: error }) ?? own;
  if (known || !isInvited) return known ?? authRedirectErrorMessage;
  return isBrokenInvitation(error, isInvited) ? invitationLinkErrorMessage : invitationNotJoinedMessage;
};

export const invitationJoinErrorMessage = "We couldn't accept this invitation. Try again.";

/** Invitation join error: the SDK's copy for a refused invitation, the server's message for an allow-listed id, else the fixed copy. */
export const invitationJoinErrorFrom = (error: unknown): string => serverMessageFor(error) ?? invitationJoinErrorMessage;

export const emailCodeInvalidMessage = 'This code is no longer valid. Request a new code.';
export const emailCodeUnavailableMessage = "We couldn't check the code. Try again.";
export const emailCodeRestartMessage = "We couldn't verify the code. Go back and start again.";

/**
 * Error copy for the emailed-code step (`/auth/validate`, resend): a failed anti-bot check has its one message; allow-listed ids (wrong, expired or spent code,
 * rate limit, ...) show the server message; Passflow being unavailable shows core's message; `error.not.found`
 * (unknown or spent challenge) asks for a new code; a raw axios failure with no response (offline, CORS, timeout)
 * asks to retry; every other server answer (401, a missing PKCE verifier, an unlisted 4xx or a 5xx) asks to start
 * again, and the screen keeps its way back to the form.
 */
export const emailCodeErrorMessage = (error: unknown): string => {
  const antiBotMessage = antiBotErrorMessageFrom(error);
  if (antiBotMessage !== null) return antiBotMessage;
  const serverMessage = serverMessageFor(error);
  if (serverMessage !== null) return serverMessage;

  if (readField(readServerError(error), 'id') === 'error.not.found') return emailCodeInvalidMessage;
  // An axios failure with no response is not converted to a PassflowError by core: nothing was decided server-side.
  if (readField(error, 'isAxiosError') === true && readField(error, 'response') === undefined) {
    return emailCodeUnavailableMessage;
  }
  return emailCodeRestartMessage;
};

// The sign-out screen.
export const signOutInfoFailedMessage = "We couldn't load this page. Try again.";
export const signOutFailedMessage = "We couldn't sign you out. Try again.";

// The tab waiting on a cross-device sign-in.
export const passwordlessWaitDeniedMessage = 'This sign-in was denied. Start again.';
export const passwordlessLinkExpiredMessage = 'This link expired. Start again.';
export const passwordlessWaitCompletedMessage = 'This sign-in was already used. Start again.';
export const passwordlessSignInFailedMessage = 'Sign-in failed. Start again.';

// The device approving a cross-device sign-in.
export const approvalInvalidMessage = 'This link is not valid. Start again from the page where you signed in.';
export const approvalExpiredMessage = 'This link expired. Start again from the page where you signed in.';
export const approvalUnavailableMessage = 'This sign-in cannot be approved here. Start again.';
export const approvalAlreadyDecidedMessage = 'This sign-in was already decided.';
export const approvalAttemptsMessage = 'Too many wrong codes. This sign-in was denied. Start again.';
export const approvalConnectionMessage = 'Check your connection and try again.';
export const approvalUnknownErrorMessage = 'Something went wrong. Try again later.';
export const approvalApprovedMessage = 'Approved. Return to the tab that started sign-in. You can close this tab.';
export const approvalDeniedMessage = 'Denied. No one was signed in. You can close this tab.';

export type ApprovalError = {
  message: string;
  /** Nothing more can be done on this screen: the form goes away. */
  terminal: boolean;
};

const approvalMatchMessage = (attemptsLeft?: number): string => {
  if (attemptsLeft === undefined) return 'Wrong code.';
  return `Wrong code. ${attemptsLeft} ${attemptsLeft === 1 ? 'try' : 'tries'} left.`;
};

/** A wrong code on the approve screen: the tries left must be read again before showing the message. */
export const isApprovalMatchError = (error: unknown): boolean =>
  readField(readServerError(error), 'id') === 'error.auth.passwordless.approval.match.invalid';

/**
 * Error copy for the approve screen. `attemptsLeft` is the count re-read after the rejection. A request Passflow did
 * not answer carries core's service-unavailable id; a plain core error with no response body may also arrive as id
 * `error.passwordless.approval` or with status 0. Nothing was decided in either case, so the screen stays.
 */
export const approvalErrorFrom = (error: unknown, attemptsLeft?: number): ApprovalError => {
  const finalMessage = setupErrorMessageFrom(error) ?? finishElsewhereMessageFrom(error);
  if (finalMessage !== null) return { message: finalMessage, terminal: true };

  const serverError = readServerError(error);
  const id = readField(serverError, 'id');

  switch (id) {
    case 'error.auth.passwordless.approval.invalid':
      return { message: approvalInvalidMessage, terminal: true };
    case 'error.auth.passwordless.approval.unavailable':
      return { message: approvalUnavailableMessage, terminal: true };
    case 'error.otp.expired':
      return { message: approvalExpiredMessage, terminal: true };
    case 'error.otp.already.used':
      return { message: approvalAlreadyDecidedMessage, terminal: true };
    case 'error.auth.passwordless.approval.match.invalid':
      return { message: approvalMatchMessage(attemptsLeft), terminal: false };
    case 'error.auth.passwordless.approval.attempts':
      return { message: approvalAttemptsMessage, terminal: true };
  }

  if (id === SERVICE_UNAVAILABLE_ERROR_ID) return { message: SERVICE_UNAVAILABLE_MESSAGE, terminal: false };
  if (id === 'error.passwordless.approval' || readField(serverError, 'status') === 0) {
    return { message: approvalConnectionMessage, terminal: false };
  }
  return { message: approvalUnknownErrorMessage, terminal: false };
};

/**
 * A failed passwordless completion. A sign-in refused by attack protection or by the app, and a rate limit, show the
 * server's text. A refused invitation, a sign-in that can't be finished on this page, an address that needs its company
 * login and a row that only another device can approve have their own copy. Passflow being unavailable (core's
 * service-unavailable id, on the completion or the exchange) shows core's message: nothing was refused, so the user can
 * try again. A failed exchange that Passflow answered comes after the row was spent, so retrying cannot work (id
 * `error.pkce.exchange`). A raw 429 on the completion itself arrives as id `error.passwordless.complete`: the code was
 * not refused, so the user can try again. A wrong code the user typed (`isTypedCode`) shows the server's text. After the
 * last allowed wrong code the server ends the request with the same answer, so only the next try says to start again. A
 * wrong code in an opened link cannot be corrected there.
 */
export const passwordlessCompleteErrorMessage = (error: unknown, isTypedCode = false): string => {
  const setupMessage = setupErrorMessageFrom(error);
  if (setupMessage !== null) return setupMessage;

  const serverError = readServerError(error);
  const id = readField(serverError, 'id');
  const refusedMessage = id === SIGN_IN_REFUSED_ERROR_ID || id === rateLimitedErrorId ? serverMessageFor(error) : null;
  if (refusedMessage !== null) return refusedMessage;
  if (id === COMPANY_LOGIN_REQUIRED_ERROR_ID) return companyLoginRequiredMessage;

  const fixedMessage = invitationErrorMessageFrom(error) ?? finishElsewhereMessageFrom(error) ?? appRefusalMessageFrom(error);
  if (fixedMessage !== null) return fixedMessage;

  if (id === 'error.auth.passwordless.approval.unavailable') return approvalUnavailableMessage;
  if (id === SERVICE_UNAVAILABLE_ERROR_ID) return SERVICE_UNAVAILABLE_MESSAGE;
  if (id === 'error.pkce.exchange') return passwordlessSignInFailedMessage;
  if (id === 'error.passwordless.complete' || readField(serverError, 'status') === 0) return approvalConnectionMessage;
  if (isTypedCode && id === 'error.otp.incorrect') return serverMessageFor(error) ?? twoFactorWrongSentCodeMessage;
  return verificationRequestErrorMessage;
};

export const resetLinkInvalidMessage = 'This link is invalid or has expired. Request a new one.';
/** The app has no sign-in with a password, so there is nothing to reset. The new-password screen has no way back: promise none. */
const resetNotOfferedMessage = "This service doesn't use passwords. Sign in another way.";
export const resetNotOfferedMessageFrom = (error: unknown): string | null =>
  serverErrorIdFrom(error) === 'error.request.challenge.unsupported.by.app' ? resetNotOfferedMessage : null;
/**
 * On the new-password screen the server sends this error only for the link that continues a sign-up. The person may or
 * may not have an invitation, and the page cannot tell.
 */
export const continuationInvitationMessage =
  'You need an invitation to create an account here. If you have one, open it again in 15 minutes.';
export const newPasswordUnavailableMessage = "We couldn't save your password. Try again.";
export const passwordSavedRateLimitedMessage =
  'Your password was saved, but we cannot send a verification code right now. Wait a few minutes, then sign in with your new password.';

/** The password was changed for a client that registered itself: the answer has no tokens, and the user signs in from the app. */
export const passwordSavedSignInAgainErrorId = 'error.reset.password_saved.sign_in_again';
export const passwordSavedSignInAgainMessage =
  'Your new password is saved. Go back to the service and sign in with your new password.';

/**
 * An error from `/auth/password/change` that comes after the password was already changed, so the screen must not ask
 * for it again: a 429 refused only the emailed code that should follow, and {@link passwordSavedSignInAgainErrorId}
 * asks for a new sign-in. That one is told by its id: any other 403 is a refused link. The limit on requests is a 429 too,
 * but it refuses the request before the password is read.
 */
export const isPasswordSavedError = (error: unknown): boolean => {
  const serverError = readServerError(error);
  const id = readField(serverError, 'id');
  return (
    id === passwordSavedSignInAgainErrorId ||
    id === 'error.verification.code.rate_limited' ||
    (readField(serverError, 'status') === 429 && id !== rateLimitedErrorId)
  );
};

/**
 * Error copy for the new-password screen (reset link or registration continuation): a password that was saved anyway has
 * its own copy; an app without passwords has its own too, and so has an app that takes invited people only; allow-listed
 * ids show the server message; Passflow being unavailable shows core's message; a refused or spent link (any other 4xx,
 * an `error.token.*` id) asks for a new one; any other server or network failure asks to retry. The raw message of
 * anything else is never shown.
 */
export const newPasswordErrorMessage = (error: unknown): string => {
  if (serverErrorIdFrom(error) === passwordSavedSignInAgainErrorId) return passwordSavedSignInAgainMessage;
  if (isPasswordSavedError(error)) return passwordSavedRateLimitedMessage;
  if (serverErrorIdFrom(error) === invitationOnlyErrorId) return continuationInvitationMessage;
  const serverMessage = resetNotOfferedMessageFrom(error) ?? serverMessageFor(error);
  if (serverMessage !== null) return serverMessage;

  const serverError = readServerError(error);
  const id = readField(serverError, 'id');
  const status = readField(serverError, 'status');
  if (typeof id === 'string' && id.startsWith('error.token.')) return resetLinkInvalidMessage;
  if (typeof status === 'number' && status >= 400 && status < 500) return resetLinkInvalidMessage;
  return newPasswordUnavailableMessage;
};

// First-time 2FA enrolment and the verify screens.
export const twoFactorSignInOverMessage = 'Your sign-in has ended. Sign in again.';
export const twoFactorSetupSavedSignInMessage = 'Your setup is saved. Sign in again.';
export const twoFactorSetupSavedNewCodeMessage =
  'Your setup is saved. Enter a new code from your authenticator app to finish signing in.';
export const twoFactorSetupCodeChangedMessage = 'Your setup code changed. Scan this new QR code.';
export const twoFactorRateLimitedMessage = 'Too many attempts. Sign in again later.';
export const twoFactorWrongCodeMessage = 'Wrong code. Check your authenticator app and try again.';
export const twoFactorWrongRecoveryCodeMessage = 'Wrong recovery code.';
export const twoFactorNotEnabledMessage =
  'Two-factor authentication is not enabled for your account. Please contact your administrator to enable 2FA.';
export const twoFactorSendFailedMessage = 'We could not send the setup email. Try again later or contact your administrator.';
export const twoFactorTryAgainMessage = 'Something went wrong. Try again.';
export const twoFactorLinkAlreadyUsedMessage = 'This link was already used. Sign in.';
export const twoFactorBackToSignInLabel = 'Back to sign in';
export const twoFactorSignInLabel = 'Sign in';
export const twoFactorSigningInAsLabel = 'Signing in as';
export const twoFactorRecoverySubtitle = 'Enter one of your recovery codes, or a one-time code from your administrator';
export const twoFactorAdminCodeNoTrustMessage = 'A one-time code from your administrator does not trust this device.';
export const twoFactorPasskeyNotUsedMessage = "The passkey wasn't used. Try again or use another way.";
export const twoFactorPasskeyRejectedMessage = "The passkey didn't work. Try again or use another way.";
export const twoFactorPasskeySubtitle = 'Use your passkey to finish signing in';
export const twoFactorUsePasskeyLabel = 'Use your passkey';
export const twoFactorPasskeyPromptingLabel = 'Waiting for your passkey…';
/** The text limit where no sign-in is going on, such as getting recovery codes. */
export const twoFactorSetupSmsQuotaMessage = "You've reached this month's limit of text messages. Try again next month.";
/** The user's monthly text quota is spent: no text was sent. */
export const twoFactorSmsQuotaMessage =
  "You've reached this month's limit of text messages. Use another way to sign in, or try again next month.";
/** The words for a wait, in whole minutes from two minutes on. */
const waitFor = (seconds: number): string => {
  if (seconds < 120) return seconds === 1 ? '1 second' : `${seconds} seconds`;
  return `${Math.ceil(seconds / 60)} minutes`;
};
/** No code was sent: the send limit is spent. `retryAfter` is the server's wait in seconds, when it named one. */
export const twoFactorSendLimitedMessage = (retryAfter?: number): string =>
  retryAfter === undefined || retryAfter <= 0
    ? 'Too many codes were sent. Try again later.'
    : `Too many codes were sent. Try again in ${waitFor(retryAfter)}.`;
/** An emailed or texted code that no longer works. */
export const twoFactorCodeExpiredMessage = 'This code no longer works. Send a new code.';
/** The code no longer works, and no new one can be sent: the month's texts are spent. */
export const twoFactorCodeExpiredNoResendMessage = 'This code no longer works.';
/** The code no longer works and no new one can be sent, but another way to sign in is on offer. */
export const twoFactorCodeExpiredUseAnotherWayMessage = 'This code no longer works. Use another way to sign in.';
/** A wrong emailed or texted code. */
export const twoFactorWrongSentCodeMessage = 'Wrong code. Check the code we sent and try again.';
export const twoFactorResendLabel = 'Send a new code';
export const twoFactorGetRecoveryCodesLabel = 'Get recovery codes';

/** Recovery codes by an emailed code need a sign-in with a stronger factor than that code. */
export const twoFactorStepUpMessage = 'Sign in again with a stronger factor first.';
export const twoFactorStepUpDetail =
  'Recovery codes need a recent sign-in with a stronger factor: an authenticator app, a passkey or a texted code. If you have none, set up an authenticator app here first.';

export const twoFactorUseRecoveryCodeLabel = 'Use a recovery code';
/** Where the code went and how long it holds. */
export const twoFactorCodeSentNote = (sentTo?: string, minutes?: number): string => {
  const where = sentTo ? `We sent a code to ${sentTo}.` : 'We sent you a code.';
  if (!minutes) return where;
  return `${where} It expires in ${minutes === 1 ? '1 minute' : `${minutes} minutes`}.`;
};
export const twoFactorSwitchLimitedMessage = 'Too many changes of method. This one still works, or try another way later.';
/** The sentence before the link that opens the list of the other methods. */
export const twoFactorUseAnotherWayPrompt = "Can't use this method?";
export const twoFactorNoUsableMethodMessage = 'None of your two-factor methods can be used here. Contact your administrator.';
export const twoFactorUseAnotherWayLabel = 'Use another way';
export const twoFactorMethodsSubtitle = 'Choose another way to sign in';
/** Names the list of the other methods for assistive technology. */
export const twoFactorMethodsListLabel = 'Other ways to sign in';

/** What each method is called. A user can hold both push methods, so each one says where the notification arrives. */
export const twoFactorMethodLabels = {
  totp: 'Authenticator app',
  email_otp: 'Email code',
  sms_otp: 'Text message code',
  passkey: 'Passkey',
  push_fcm: 'Push notification (mobile app)',
  push_webpush: 'Push notification (browser)',
};

/** What each method the sign-in screen can take is called. */
export const twoFactorSignInMethodLabels = {
  totp: twoFactorMethodLabels.totp,
  email_otp: twoFactorMethodLabels.email_otp,
  sms_otp: twoFactorMethodLabels.sms_otp,
  passkey: twoFactorMethodLabels.passkey,
  push_webpush: 'Approve on another browser',
  recovery_codes: 'Recovery code',
};

export type EnrollmentFailure =
  | 'over'
  | 'rate_limited'
  /** No code was sent: the user's monthly text quota is spent. Another method still works. */
  | 'sms_quota'
  /** No code was sent: the app's send limit is spent for now. */
  | 'send_limited'
  /** The emailed or texted code is spent, replaced or used up: a new one can be sent. */
  | 'code_expired'
  | 'wrong_code'
  | 'setup_incomplete'
  | 'not_allowed'
  | 'send_failed'
  | 'unavailable'
  | 'other';

/** The id of a server error, in a `PassflowError` or a raw axios rejection's object body. */
export const serverErrorIdFrom = (error: unknown): unknown => readField(readServerError(error), 'id');

/** The HTTP status of a server error. `readServerError` skips a raw string body, so its response is read too. */
export const serverErrorStatusFrom = (error: unknown): unknown =>
  readField(readServerError(error), 'status') ?? readField(readField(error, 'response'), 'status');

/** The SDK's text for a 5xx, whose own message is not written for the user, else `null`. */
export const serverFailureMessageFrom = (error: unknown): string | null =>
  Number(serverErrorStatusFrom(error)) >= 500 ? (serverMessageFor(error) ?? approvalUnknownErrorMessage) : null;

/** The refused parents: a retry gets the same answer. */
const OVER_PARENT_IDS: ReadonlySet<unknown> = new Set([
  'error.auth.flow.parent.not.found',
  'error.auth.flow.parent.expired',
  'error.auth.flow.parent.completed',
  'error.auth.flow.parent.kind',
  'error.auth.flow.parent.pkce.missing',
]);

/** Core throws these with no id or status once its 5 minute pending state has gone. */
const OVER_MESSAGES: ReadonlySet<unknown> = new Set([
  '2FA verification expired or not required. User must sign in first.',
  'No TFA token found. User must sign in first.',
]);

/**
 * What a failed confirm, verify, begin or send means for the sign-in. The order matters: several ids answer 401 and do
 * not mean the sign-in ended. Network errors, core's format errors and a `TypeError` from a string body are `other`.
 */
export const enrollmentFailureFrom = (error: unknown): EnrollmentFailure => {
  const id = serverErrorIdFrom(error);
  const status = serverErrorStatusFrom(error);

  // Core types the refusals of a code send; any other 429 stays the end of the sign-in.
  if (error instanceof PassflowSmsQuotaExceededError) return 'sms_quota';
  if (error instanceof PassflowSendLimitError) return 'send_limited';
  if (status === 429 || id === 'error.2fa.rate_limit_exceeded') return 'rate_limited';
  if (id === 'error.otp.expired') return 'code_expired';
  if (id === 'error.api.request.2fa_code.invalid' || id === 'error.2fa.recovery_code.invalid') return 'wrong_code';
  if (id === 'error.2fa.verify.fail.error') return 'wrong_code';
  if (id === 'error.2fa.setup.incomplete') return 'setup_incomplete';
  if (id === 'error.2fa.enrollment.not_allowed') return 'not_allowed';
  if (id === 'error.2fa.setup_link.send_failed') return 'send_failed';
  if (status === 501 || id === 'error.not.implemented') return 'unavailable';
  if (id === 'error.2fa.not_enabled' || id === 'error.2fa.storage.error') return 'other';
  if (OVER_PARENT_IDS.has(id) || FINISH_ELSEWHERE_IDS.has(id)) return 'over';
  if (status === 401 || id === 'PKCE_VERIFIER_MISSING' || id === 'error.pkce.exchange') return 'over';
  if (OVER_MESSAGES.has(readField(error, 'message'))) return 'over';
  return 'other';
};

/** A social or SSO sign-in that could not be started. */
export const federatedStartFailedMessage = "We couldn't start the sign-in. Try again.";

/**
 * The message for a social sign-in start that core could not make: a failed anti-bot check has its one message;
 * Passflow being unavailable shows core's message; a sign-in refused by attack protection or by the app shows the
 * server's text; a sign-in that can't be finished on this page has its own copy; everything else shows the fixed copy.
 */
export const federatedStartErrorMessage = (error: unknown): string => {
  const setupMessage = setupErrorMessageFrom(error);
  if (setupMessage !== null) return setupMessage;

  const antiBotMessage = antiBotErrorMessageFrom(error);
  if (antiBotMessage !== null) return antiBotMessage;

  const id = serverErrorIdFrom(error);
  if (id === SERVICE_UNAVAILABLE_ERROR_ID) return SERVICE_UNAVAILABLE_MESSAGE;
  if (id === SIGN_IN_REFUSED_ERROR_ID) return serverMessageFor(error) ?? federatedStartFailedMessage;
  return finishElsewhereMessageFrom(error) ?? appRefusalMessageFrom(error) ?? federatedStartFailedMessage;
};

/** The message for an SSO start that core could not make. The server's text for a listed id says why. */
export const ssoStartErrorMessage = (error: unknown): string =>
  antiBotErrorMessageFrom(error) ?? serverMessageFor(error) ?? federatedStartFailedMessage;

/** For an app that has only companies' own connections and no other way to sign in. */
export const companyLoginAddressMessage = "Sign in at your company's sign-in address.";

export const ssoLoginPageNotFoundMessage =
  'This sign-in page was not found. Check the link, or ask your administrator for a new one.';
export const ssoLoginPageFailedMessage = "We couldn't load this page. Try again.";
