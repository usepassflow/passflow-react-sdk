import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { appOrigin, type CredentialFlow, setupEmailFlow, successUrl } from './email-verification.helpers';
import appSettings from './responses/app-settings.json';
import { publicKeyOptions, stubPasskey } from './two-factor-passkey.helpers';

export type KeySetting = 'off' | 'second_factor' | 'sign_in' | undefined;
export type KeyKind = 'webauthn' | 'passkey';
export const mailbox = 'key-user@example.com';

export async function setupKeyApp(
  page: Page,
  setting: KeySetting,
  { passkeys = true, pkce = false, username = false, passkeyOnly = false, provenEmail = false } = {},
) {
  await setupEmailFlow(page);
  // Keep unexpected ceremonies inside the mock server too; a routing regression must not hit a live API.
  await page.route(/\/auth\/(?:webauthn|passkey)\//, (route) => route.fulfill({ status: 404, json: {} }));
  const strategies = appSettings.auth_strategies.filter((entry) => entry.type === 'passkey' ? passkeys : !passkeyOnly);
  if (username) strategies.push({ type: 'internal', strategy: { identity: 'username', challenge: 'password', transport: 'none' } });
  await page.route('**/app/settings', (route) => route.fulfill({ json: {
    ...appSettings, auth_strategies: strategies, force_passwordless_login: false,
    pkce_enabled: pkce, defaults: { redirect: successUrl },
    ...(setting === undefined ? {} : { security_keys: setting }),
    ...(provenEmail ? { registration_requires_proven_email: true } : {}),
  } }));
}

export const keyButton = (page: Page, flow: CredentialFlow, kind: KeyKind = 'webauthn') =>
  page.getByRole('button', {
    name: `Sign ${flow === 'signin' ? 'In' : 'Up'} with a ${kind === 'passkey' ? 'Passkey' : 'Security Key'}`,
    exact: true,
  });

export async function openKeyForm(page: Page, flow: CredentialFlow, query = '', label = 'Email') {
  await page.goto(`${appOrigin}/web/${flow}${query}`);
  const input = page.getByLabel(label, { exact: true });
  // Either flow can start in the discoverable-only layout. Select the form with an identifier.
  await expect(input.or(page.getByText('Passwordless experience', { exact: true })).first()).toBeVisible();
  if (!(await input.isVisible())) await page.getByText('Passwordless experience', { exact: true }).click();
  await expect(input).toBeVisible();
  return input;
}

export const ceremonyPath = (flow: CredentialFlow, kind: KeyKind = 'webauthn') =>
  `/auth/${kind}/${flow === 'signin' ? 'authenticate' : 'register'}`;

export async function stubKeyBrowser(page: Page, flow: CredentialFlow, cancel = false) {
  if (flow === 'signin') return stubPasskey(page, cancel);
  await page.addInitScript((cancelled) => {
    // Counted the way `stubPasskey` counts, so `passkeyPrompts` reads either flow.
    const browser = window as Window & { passkeyPrompts?: number };
    browser.passkeyPrompts = 0;
    Object.defineProperty(navigator.credentials, 'create', {
      configurable: true,
      value: async () => {
        browser.passkeyPrompts = (browser.passkeyPrompts ?? 0) + 1;
        if (cancelled) throw new DOMException('Prompt closed', 'NotAllowedError');
        const bytes = (n: number) => Uint8Array.of(n).buffer;
        return {
          id: 'AQ', rawId: bytes(1), type: 'public-key', authenticatorAttachment: 'cross-platform',
          getClientExtensionResults: () => ({}),
          response: {
            clientDataJSON: bytes(2), attestationObject: bytes(3), getTransports: () => ['usb'],
            getPublicKey: () => bytes(4), getAuthenticatorData: () => bytes(5), getPublicKeyAlgorithm: () => -7,
          },
        };
      },
    });
  }, cancel);
}

export async function mockCeremony(page: Page, flow: CredentialFlow, answer: unknown, kind: KeyKind = 'webauthn') {
  const path = ceremonyPath(flow, kind);
  const starts: Record<string, unknown>[] = [];
  const completes: Record<string, unknown>[] = [];
  await page.route(`**${path}/start`, (route) => {
    starts.push(route.request().postDataJSON());
    const publicKey = flow === 'signin'
      ? { ...publicKeyOptions, allowCredentials: [{ id: 'AQ', type: 'public-key' }] }
      : {
          challenge: publicKeyOptions.challenge,
          rp: { id: 'localhost', name: 'Test app' }, user: { id: 'AQ', name: mailbox, displayName: 'Mailbox' },
          pubKeyCredParams: [{ type: 'public-key', alg: -7 }], excludeCredentials: [],
        };
    return route.fulfill({ json: { challenge_id: 'ceremony-id', publicKey } });
  });
  await page.route(`**${path}/complete`, (route) => {
    completes.push(route.request().postDataJSON());
    return route.fulfill({ json: answer });
  });
  return { starts, completes };
}
