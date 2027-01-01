import { type FC, useState } from 'react';
import { KeyListAction, KeyListStack, LoginScreen } from '@/components/ui';
import { useAppSettings } from '@/hooks';
import { useLoginChrome } from '@/hooks/use-login-chrome';
import { useRecoveryCodesOffer } from '@/hooks/use-recovery-codes-offer';
import { canManageSecurityKeys } from '@/utils/security-keys';
import { getTwoFactorRecoveryCodesScreen } from '../form/two-factor-setup/setup-screen';
import { Wrapper } from '../form/wrapper';
import { KeySection } from './key-section';

export type PasskeyProps = {
  /** The WebAuthn relying party id new keys are created for. Defaults to this page's host name. */
  relyingPartyId?: string;
  /** @deprecated Use `relyingPartyId`, which wins when both are given. */
  relaingPartyId?: string;
};

const CODES_TITLE = 'Save your recovery codes';
const LOG_IN_AGAIN = 'log out and log in again with your passkey. Then come back to this page within 10 minutes.';

/** What the button for the codes says, and the page it opens. */
const codesCopy = (left: number) =>
  left === 0
    ? {
        text: "You have no recovery codes. One helps you get back in when you can't log in.",
        logIn: `To get them, ${LOG_IN_AGAIN}`,
        action: 'Get recovery codes',
        title: CODES_TITLE,
        message: "If you can't log in, one of these codes helps you get back in. Each works once.",
        confirm: 'Show my codes',
      }
    : {
        text: `You have ${left} recovery ${left === 1 ? 'code' : 'codes'} left.`,
        logIn: `To get new ones, ${LOG_IN_AGAIN}`,
        action: 'Replace recovery codes',
        title: 'Replace your recovery codes',
        message: `You get new codes. The ${left === 1 ? 'code you have left stops' : `${left} codes you have left stop`} working at once.`,
        confirm: 'Replace my codes',
      };

/**
 * The signed-in user's passkeys and, unless the app turned security keys off, their security keys: each listed with
 * rename and remove, and a button to add one. Where the app takes recovery codes, a button gets or replaces them, and a
 * first passkey brings the offer by itself.
 */
export const Passkey: FC<PasskeyProps> = ({ relyingPartyId, relaingPartyId }) => {
  const { appSettings } = useAppSettings();
  const appChrome = useLoginChrome();
  const offer = useRecoveryCodesOffer();
  const [hasPasskey, setHasPasskey] = useState(false);
  // Only once settings are known, so an app with security keys off never shows the section or reads its list.
  const showSecurityKeys = appSettings !== null && canManageSecurityKeys(appSettings);
  const rpId = relyingPartyId ?? relaingPartyId ?? window.location.hostname;

  if (offer.phase === 'codes') {
    const { state } = getTwoFactorRecoveryCodesScreen({ codes: offer.codes, busy: false, onContinue: offer.close });
    const chrome = { ...appChrome, title: CODES_TITLE, subtitle: "Use one if you can't log in." };
    return <LoginScreen chrome={chrome} state={state} />;
  }

  if (offer.phase === 'offer') {
    const copy = codesCopy(offer.codesLeft ?? 0);
    return (
      <LoginScreen
        chrome={{ ...appChrome, title: copy.title }}
        state={{
          kind: 'status',
          tone: 'info',
          infoIcon: 'info',
          message: copy.message,
          detail: offer.mayLogInAgain
            ? 'You may have to log in again first. Then come back to this page and ask for the codes again.'
            : undefined,
          error: offer.error,
          primaryAction: { label: copy.confirm, busy: offer.busy, onClick: () => void offer.showCodes() },
          secondaryAction: { label: 'Not now', onClick: offer.close },
          testId: 'recovery-codes-offer',
        }}
      />
    );
  }

  const { codesLeft, mustLogInFirst } = offer;
  // Without a passkey there are no first codes yet: the first passkey brings the offer.
  const hasCodesSection = codesLeft !== null && (hasPasskey || (codesLeft > 0 && !mustLogInFirst));
  const codes = hasCodesSection ? codesCopy(codesLeft) : null;
  return (
    <Wrapper title={showSecurityKeys ? 'Passkeys and security keys' : 'Passkeys'} {...appChrome}>
      <KeyListStack>
        <KeySection
          kind='passkey'
          relyingPartyId={rpId}
          withHeading={showSecurityKeys}
          onListed={setHasPasskey}
          onFirstAdded={() => void offer.openAfterFirstPasskey()}
        />
        {showSecurityKeys ? <KeySection kind='security-key' relyingPartyId={rpId} withHeading /> : null}
        {codes ? (
          <KeyListAction
            heading='Recovery codes'
            testId='recovery-codes'
            {...(mustLogInFirst
              ? { text: `${codes.text} ${codes.logIn}` }
              : { text: codes.text, actionLabel: codes.action, onAction: () => void offer.open() })}
          />
        ) : null}
      </KeyListStack>
    </Wrapper>
  );
};
