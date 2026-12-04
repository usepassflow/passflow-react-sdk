/** Words of the page that approves a sign-in from another browser. */

export const pushApprovalApprovedMessage = 'Approved. Go back to the sign-in screen to continue. You can close this tab.';
export const pushApprovalDeniedMessage = "Sign-in refused. If you didn't try to sign in, change your password.";
export const pushApprovalAlreadyApprovedMessage = 'This sign-in was already approved.';
export const pushApprovalAlreadyRefusedMessage = 'This sign-in was already refused.';
export const pushApprovalAlreadyAnsweredMessage = 'This sign-in request was already answered.';
export const pushApprovalExpiredMessage = 'This sign-in request has expired or was replaced by a newer one.';
export const pushApprovalLastTryMessage = 'That was the last try. This sign-in request has ended.';
export const pushApprovalCannotApproveMessage =
  "This browser can't approve sign-ins. Open the request on the browser where you turned on sign-in approvals.";
export const pushApprovalRateLimitedMessage = 'Too many tries. Wait a minute, then try again.';
export const pushApprovalLoadFailedMessage = "We couldn't load the sign-in request. Try again.";
export const pushApprovalAnswerFailedMessage = "We couldn't send your answer. Try again.";
export const pushApprovalInvalidMessage = 'This link is missing its sign-in request.';

/** The form's error after a wrong number, with the tries left. */
export const pushApprovalWrongNumberMessage = (attemptsLeft: number): string =>
  `That number doesn't match. ${attemptsLeft} ${attemptsLeft === 1 ? 'try' : 'tries'} left.`;

/** The message for a request answered before this browser's answer. */
export const pushApprovalDecidedMessage = (state?: 'approved' | 'denied'): string => {
  if (state === 'approved') return pushApprovalAlreadyApprovedMessage;
  if (state === 'denied') return pushApprovalAlreadyRefusedMessage;
  return pushApprovalAlreadyAnsweredMessage;
};
