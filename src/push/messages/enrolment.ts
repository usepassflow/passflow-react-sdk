/** Words of the sign-in approvals card on a signed-in page. */
export const pushEnrolmentMessages = {
  heading: 'Sign-in approvals',
  checking: 'Checking this browser…',
  unsupported: "This browser can't receive sign-in requests.",
  unavailable: "Sign-in approvals aren't turned on for this app.",
  idle: 'Get a notification in this browser when someone signs in to your account, and approve it here.',
  turnOn: 'Turn on',
  turningOn: 'Turning on…',
  permissionDenied: 'Notifications are blocked for this site. Allow them in your browser settings, then try again.',
  stepUp: "Confirm it's you to turn on sign-in approvals.",
  confirm: "Confirm it's you",
  enrolled: 'This browser gets sign-in requests.',
  turnOnAgain: 'Turn on again',
  turnOff: 'Turn off',
  turningOff: 'Turning off…',
  deviceLimit: 'Sign-in approvals are on in 10 browsers, the most allowed. Turn them off in one, then try again.',
  browsersLabel: 'Browsers with sign-in approvals',
  tryAgain: 'Try again',
} as const;

/** Error messages of the sign-in approvals card, one per failure. */
export const pushEnrolmentErrors = {
  cannotEnrol: "This browser can't be set up for sign-in approvals. Sign out, sign in again, then try again.",
  emailRequired: 'Verify your email address first. We email you if a sign-in is refused.',
  failed: "We couldn't turn on sign-in approvals. Try again.",
  rateLimited: 'Too many tries. Wait a minute, then try again.',
  subscribeFailed: "Your browser couldn't turn on notifications. Try again.",
  turnOffFailed: "We couldn't turn off sign-in approvals. Try again.",
} as const;
