/**
 * Where the reset link leads, for the login that follows the new password. It is used once and kept in memory only:
 * a login that leaves the page forgets it, and the person ends at the app's own default.
 */
export const afterPasswordReset: { current?: string } = {};
