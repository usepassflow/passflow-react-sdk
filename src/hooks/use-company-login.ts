import type { AppSettings, PassflowSsoCompanyLogin } from '@passflow/core';
import { useRef, useState } from 'react';
import type { AuthUiError } from '@/types';
import { emailRegex } from '@/utils';
import { checksUnavailableErrorId, invalidEmailErrorId, serverErrorIdFrom } from '@/utils/auth-error';
import { ssoOf } from '@/utils/sso';
import { usePassflow } from './use-passflow';

type CompanyOffer = { connectionId: string; note: string };

/** The form is locked while it asks, so a late answer counts as `none`. */
const ASK_TIMEOUT_MS = 5000;

/**
 * What the page did with the answer. `none`: it goes on as usual, also when the same address was offered its company
 * login before.
 */
export type CompanyLoginAsked = 'none' | 'offered' | 'opened' | 'invalid-email' | 'unavailable';

/**
 * Asks whether the typed address belongs to a company with a login of its own. The answer for the last identifier is
 * kept, so each address is asked about once.
 */
export const useCompanyLogin = ({
  appSettings,
  open,
}: {
  appSettings: AppSettings | null | undefined;
  /** The form's own SSO start. */
  open: (connectionId: string, loginHint?: string) => void;
}) => {
  const passflow = usePassflow();
  const { isEnabled, isOnly } = ssoOf(appSettings);
  const [offer, setOffer] = useState<CompanyOffer | null>(null);
  const [isAsking, setIsAsking] = useState(false);
  const known = useRef<{ identifier: string; answer: PassflowSsoCompanyLogin } | null>(null);

  /**
   * Opens the login an identifier must use: `connectionId` from a refusal, else the one known for it. `false`: none is
   * known, or the app has SSO off, where the server refuses every start.
   */
  const openRequired = (identifier: string, connectionId?: string): boolean => {
    if (!isEnabled) return false;
    if (connectionId) known.current = { identifier, answer: { company_login: 'required', connection_id: connectionId } };
    if (known.current?.identifier !== identifier || known.current.answer.company_login !== 'required') return false;
    open(known.current.answer.connection_id, emailRegex.test(identifier) ? identifier : undefined);
    return true;
  };

  /** `note` is the text of the offer. */
  const ask = async (email: string | undefined, note: string): Promise<CompanyLoginAsked> => {
    if (!isEnabled || isOnly || !email || !emailRegex.test(email)) return 'none';
    const isKnown = known.current?.identifier === email;
    if (!isKnown) {
      setIsAsking(true);
      try {
        const answer = await Promise.race([
          passflow.ssoCompanyLogin(email),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), ASK_TIMEOUT_MS)),
        ]);
        if (!answer) return 'none';
        known.current = { identifier: email, answer };
      } catch (error) {
        const id = serverErrorIdFrom(error);
        if (id === invalidEmailErrorId) return 'invalid-email';
        return id === checksUnavailableErrorId ? 'unavailable' : 'none';
      } finally {
        setIsAsking(false);
      }
    }
    if (openRequired(email)) return 'opened';
    const answer = known.current?.answer;
    if (answer?.company_login !== 'possible') return 'none';
    setOffer({ connectionId: answer.connection_id, note });
    return isKnown ? 'none' : 'offered';
  };

  /** The error without its connection in an app with SSO off: there it cannot be started. */
  const startable = (error: AuthUiError | null): AuthUiError | null =>
    error && !isEnabled ? { ...error, connectionId: undefined } : error;

  return { offer, clearOffer: () => setOffer(null), isAsking, ask, openRequired, startable };
};
