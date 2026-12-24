/** Words of the sign-in approvals card on a signed-in page. */
export const pushEnrolmentMessages = {
  heading: 'Sign-in approvals',
  checking: 'Checking this browser…',
  unsupported: "This browser doesn't support sign-in approvals.",
  unavailable: "Sign-in approvals aren't set up. Contact customer support.",
  idle: 'Approve your sign-ins from this browser.',
  replacesOtherApp: 'Turning this on stops sign-in approvals for anyone else who uses this browser.',
  turnOn: 'Turn on',
  turningOn: 'Turning on…',
  permissionDenied: 'This browser blocks notifications for this site. Allow them in the browser settings, then try again.',
  stepUp: "Confirm it's you to turn on sign-in approvals.",
  confirm: "Confirm it's you",
  enrolled: 'Sign-in approvals are on in this browser.',
  turnOnAgain: 'Set up again',
  turnOff: 'Turn off',
  turningOff: 'Turning off…',
  deviceLimit:
    'The sign-in approval screen already opens in 10 browsers, the most allowed. Turn off sign-in approvals in one of those browsers to use this one.',
  browsersLabel: 'Browsers with sign-in approvals',
  tryAgain: 'Try again',
} as const;

/**
 * Error messages of the sign-in approvals card, one per failure. `failed` and `subscribeFailed` show above a
 * `Try again` button; `turnOffFailed` shows where the turn-off action is the way to try again.
 */
export const pushEnrolmentErrors = {
  cannotEnrol: "We couldn't turn on sign-in approvals in this browser. Sign out and back in, then try again.",
  emailRequired: 'Verify your email first. We email you if you refuse a sign-in.',
  failed: "We couldn't turn on sign-in approvals.",
  rateLimited: 'Too many tries. Wait a minute, then try again.',
  subscribeFailed: "This browser couldn't turn on notifications.",
  turnOffFailed: "We couldn't turn off sign-in approvals. Try again.",
} as const;
