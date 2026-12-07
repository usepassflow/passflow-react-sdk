import type { FC } from 'react';
import { KeyListStack } from '@/components/ui';
import { useAppSettings } from '@/hooks';
import { canManageSecurityKeys } from '@/utils/security-keys';
import { Wrapper } from '../form/wrapper';
import { KeySection } from './key-section';

export type PasskeyProps = {
  /** The WebAuthn relying party id new keys are created for. Defaults to this page's host name. */
  relyingPartyId?: string;
  /** @deprecated Use `relyingPartyId`, which wins when both are given. */
  relaingPartyId?: string;
};

/**
 * The signed-in user's passkeys and, unless the app turned security keys off, their security keys: each listed with
 * rename and remove, and a button to add one.
 */
export const Passkey: FC<PasskeyProps> = ({ relyingPartyId, relaingPartyId }) => {
  const { appSettings, currentStyles, loginAppTheme } = useAppSettings();
  // Only once settings are known, so an app with security keys off never shows the section or reads its list.
  const showSecurityKeys = appSettings !== null && canManageSecurityKeys(appSettings);
  const rpId = relyingPartyId ?? relaingPartyId ?? window.location.hostname;

  return (
    <Wrapper
      title={showSecurityKeys ? 'Passkeys and security keys' : 'Passkeys'}
      customCss={currentStyles?.custom_css}
      customLogo={currentStyles?.logo_url}
      removeBranding={loginAppTheme?.remove_passflow_logo}
    >
      <KeyListStack>
        <KeySection kind='passkey' relyingPartyId={rpId} withHeading={showSecurityKeys} />
        {showSecurityKeys ? <KeySection kind='security-key' relyingPartyId={rpId} withHeading /> : null}
      </KeyListStack>
    </Wrapper>
  );
};
