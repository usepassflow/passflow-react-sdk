import type { FC } from 'react';
import { KeyListStack, LoginScreen } from '@/components/ui';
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

/**
 * The signed-in user's passkeys and, unless the app turned security keys off, their security keys: each listed with
 * rename and remove, and a button to add one. After a first passkey it offers recovery codes, where the app takes them.
 */
export const Passkey: FC<PasskeyProps> = ({ relyingPartyId, relaingPartyId }) => {
  const { appSettings } = useAppSettings();
  const appChrome = useLoginChrome();
  const offer = useRecoveryCodesOffer();
  // Only once settings are known, so an app with security keys off never shows the section or reads its list.
  const showSecurityKeys = appSettings !== null && canManageSecurityKeys(appSettings);
  const rpId = relyingPartyId ?? relaingPartyId ?? window.location.hostname;

  if (offer.phase === 'codes') {
    const { state } = getTwoFactorRecoveryCodesScreen({ codes: offer.codes, busy: false, onContinue: offer.close });
    const chrome = { ...appChrome, title: CODES_TITLE, subtitle: 'Use one if you lose your passkey.' };
    return <LoginScreen chrome={chrome} state={state} />;
  }

  if (offer.phase === 'offer') {
    return (
      <LoginScreen
        chrome={{ ...appChrome, title: CODES_TITLE }}
        state={{
          kind: 'status',
          tone: 'info',
          infoIcon: 'info',
          message: 'If you lose your passkey, one of these codes helps you get back in. Each works once.',
          error: offer.error,
          primaryAction: { label: 'Show my codes', busy: offer.busy, onClick: () => void offer.showCodes() },
          secondaryAction: { label: 'Not now', onClick: offer.close },
          testId: 'recovery-codes-offer',
        }}
      />
    );
  }

  return (
    <Wrapper title={showSecurityKeys ? 'Passkeys and security keys' : 'Passkeys'} {...appChrome}>
      <KeyListStack>
        <KeySection
          kind='passkey'
          relyingPartyId={rpId}
          withHeading={showSecurityKeys}
          onFirstAdded={() => void offer.open()}
        />
        {showSecurityKeys ? <KeySection kind='security-key' relyingPartyId={rpId} withHeading /> : null}
      </KeyListStack>
    </Wrapper>
  );
};
