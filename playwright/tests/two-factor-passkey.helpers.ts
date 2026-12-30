import type { Page } from '@playwright/test';
import { appOrigin } from './email-verification.helpers';

export const publicKeyOptions = { challenge: 'AQID', rpId: new URL(appOrigin).hostname, userVerification: 'preferred' };

export async function stubPasskey(page: Page, cancel = false) {
  await page.addInitScript((cancelled) => {
    const browser = window as Window & { passkeyPrompts?: number };
    browser.passkeyPrompts = 0;
    const bytes = (value: number) => new Uint8Array([value]).buffer;
    Object.defineProperty(navigator.credentials, 'get', {
      configurable: true,
      value: async () => {
        browser.passkeyPrompts = (browser.passkeyPrompts ?? 0) + 1;
        if (cancelled) throw new DOMException('Passkey prompt closed', 'NotAllowedError');
        return {
          id: 'AQ',
          rawId: bytes(1),
          type: 'public-key',
          authenticatorAttachment: 'platform',
          response: { authenticatorData: bytes(2), clientDataJSON: bytes(3), signature: bytes(4), userHandle: bytes(5) },
          getClientExtensionResults: () => ({}),
        };
      },
    });
  }, cancel);
}

export const passkeyPrompts = (page: Page) =>
  page.evaluate(() => (window as Window & { passkeyPrompts?: number }).passkeyPrompts);

export const expectedAssertion = {
  id: 'AQ',
  rawId: 'AQ',
  type: 'public-key',
  response: { authenticatorData: 'Ag', clientDataJSON: 'Aw', signature: 'BA', userHandle: 'BQ' },
};
