import type { AppSettings } from '@passflow/core';
import { loginGateRefusedMessage } from './auth-error';

/** `@passflow/core` does not type this setting yet. Only an app with a text of its own has it. */
type LoginGateSettings = AppSettings & { login_gate_refusal_text?: unknown };

/**
 * The app's own refusal text in place of our default one; any other message stays. `null`: the settings are not read
 * yet, so show nothing. It compares the text, because only a string passes from a thrown error to the error page.
 */
export const withLoginGateText = (message: string, settings: AppSettings | null): string | null => {
  if (message !== loginGateRefusedMessage) return message;
  if (!settings) return null;
  const text = (settings as LoginGateSettings).login_gate_refusal_text;
  return (typeof text === 'string' && text.trim()) || message;
};
