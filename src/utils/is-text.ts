/** A non-empty string: the check every reader of server-sent labels, scopes and entries uses. */
export const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';
