/** Words of the page that approves a sign-in from another browser. */

export const pushApprovalApprovedMessage = 'Approved. Go back to your sign-in screen.';
export const pushApprovalDeniedMessage = "Sign-in refused. If you didn't start it, change your password.";
export const pushApprovalAlreadyApprovedMessage = 'Sign-in already approved.';
export const pushApprovalAlreadyRefusedMessage = 'Sign-in already refused.';
export const pushApprovalAlreadyAnsweredMessage = 'Sign-in request already answered.';
export const pushApprovalExpiredMessage = 'This sign-in request has ended.';
export const pushApprovalLastTryMessage =
  'Wrong number 3 times, so this request has ended. Start the sign-in again on the other device.';
export const pushApprovalCannotApproveMessage = 'Open this request in the browser where you turned on sign-in approvals.';
export const pushApprovalRateLimitedMessage = 'Too many tries. Wait a minute, then try again.';
/** Shown above a `Try again` button. */
export const pushApprovalLoadFailedMessage = "We couldn't load the sign-in request.";
/** Shown in the form, whose own button sends the answer again. */
export const pushApprovalAnswerFailedMessage = "We couldn't send your answer. Try again.";
export const pushApprovalInvalidMessage = "This link isn't valid.";

/** The form's error after a wrong number, with the tries left. */
export const pushApprovalWrongNumberMessage = (attemptsLeft: number): string =>
  `Wrong number. ${attemptsLeft} ${attemptsLeft === 1 ? 'try' : 'tries'} left.`;

/** The message for a request answered before this browser's answer. */
export const pushApprovalDecidedMessage = (state?: 'approved' | 'denied'): string => {
  if (state === 'approved') return pushApprovalAlreadyApprovedMessage;
  if (state === 'denied') return pushApprovalAlreadyRefusedMessage;
  return pushApprovalAlreadyAnsweredMessage;
};
