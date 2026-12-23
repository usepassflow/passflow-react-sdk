/** Digits in an emailed or texted code, as the server says: a whole number from 4 to 8, else six. */
export const sentCodeDigits = (digits: unknown): number =>
  typeof digits === 'number' && Number.isInteger(digits) && digits >= 4 && digits <= 8 ? digits : 6;
