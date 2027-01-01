/** A recovery code or token as it is sent: the server removes dashes itself, but no spaces. */
export const withoutSpaces = (code: string): string => code.replace(/\s/g, '');

/** How our screens show a new recovery code: groups of four. One that has dashes already stays as it is. */
export const groupRecoveryCode = (code: string): string =>
  code.includes('-') ? code : (code.match(/.{1,4}/g) ?? []).join('-');
