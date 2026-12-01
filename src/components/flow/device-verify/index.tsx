import type { FC } from 'react';
import { useEffect, useRef } from 'react';
import { LoginScreen } from '@/components/ui';
import { withHydration } from '@/hocs/with-hydration';
import { useAntiBot } from '@/hooks/use-anti-bot';
import { useDeviceVerify } from '@/hooks/use-device-verify';
import { getDeviceLoginScreenProps, waitsForVendorCheck } from './screen';

/**
 * RFC 8628 device verification controller.
 *
 * The server selects consent, full-login, or passkey mode. This component owns
 * the state transition and automatic passkey attempt; the Storybook-backed
 * LoginScreen owns every visual state.
 */
const DeviceVerifyFlowScreen: FC = () => {
  const device = useDeviceVerify();
  const attemptedPasskeyChallenge = useRef<string | null>(null);
  const { confirmWithPasskey } = device;
  const challengeKey = device.info?.csrf_token ?? null;
  const isAutomaticPasskeyReady =
    device.info?.mode === 'passkey' && device.status === 'ready' && !device.error && !waitsForVendorCheck(device.info);

  useEffect(() => {
    if (!isAutomaticPasskeyReady || !challengeKey || attemptedPasskeyChallenge.current === challengeKey) return;

    attemptedPasskeyChallenge.current = challengeKey;
    void confirmWithPasskey();
  }, [challengeKey, confirmWithPasskey, isAutomaticPasskeyReady]);

  // An app that only lets humans sign in asks for its check here too; the info names it, the page has no app settings.
  const antiBot = useAntiBot(device.info);

  const screen = getDeviceLoginScreenProps(device);
  return screen ? <LoginScreen {...screen} antiBot={antiBot} /> : null;
};

export const DeviceVerifyFlow = withHydration(DeviceVerifyFlowScreen);
