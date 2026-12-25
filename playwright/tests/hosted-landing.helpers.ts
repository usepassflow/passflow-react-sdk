import { generateKeyPairSync, type KeyObject, sign } from 'node:crypto';
import type { Page } from '@playwright/test';
import { appOrigin } from './email-verification.helpers';

// The hosted login with no `appid`: discovery answers with the default login app, and tokens that arrive in the URL are
// signed the way the server signs them.
export const DEFAULT_LOGIN_APP = 'default-login-app';
export const NEVER_STORED = 'state-from-the-callback';
export const SIGNED_IN = "You're signed in";

// `**/settings` would also match `/app/settings`: discovery is the `/settings` path alone.
export const DISCOVERY = (url: URL) => url.pathname === '/settings';

export const installDiscovery = (page: Page) =>
  page.route(DISCOVERY, (route) => route.fulfill({ json: { login_app: { app_id: DEFAULT_LOGIN_APP, scopes: ['openid'] } } }));

// Core verifies tokens from the URL against the server's published keys and issuer, and the app id: these sign them
// the way the server does, and publish the key where core looks for it.
export const ISSUER = `${appOrigin}/`;
export const KEY_ID = 'landing-key';
export const serverKey = generateKeyPairSync('ec', { namedCurve: 'P-256' });

export const signedJwt = (claims: Record<string, unknown>, key: KeyObject = serverKey.privateKey) => {
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: KEY_ID })).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({ sub: 'federated-user', iss: ISSUER, aud: [DEFAULT_LOGIN_APP], exp: 4102444800, ...claims }),
  ).toString('base64url');
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), { key, dsaEncoding: 'ieee-p1363' });
  return `${header}.${payload}.${signature.toString('base64url')}`;
};

/** Tokens for the app in `aud`; with an `email`, an ID token that names it too. */
export const signedTokens = (key?: KeyObject, aud: string[] = [DEFAULT_LOGIN_APP], email?: string) => ({
  access_token: signedJwt({ type: 'access', aud }, key),
  refresh_token: signedJwt({ type: 'refresh', aud }, key),
  ...(email ? { id_token: signedJwt({ type: 'id_token', aud, email }, key) } : {}),
});

export const installServerKeys = async (page: Page) => {
  await page.route('**/.well-known/openid-configuration', (route) => route.fulfill({ json: { issuer: ISSUER } }));
  await page.route('**/.well-known/jwks.json', (route) =>
    route.fulfill({ json: { keys: [{ ...serverKey.publicKey.export({ format: 'jwk' }), kid: KEY_ID, alg: 'ES256', use: 'sig' }] } }),
  );
};

type Landed = { access_token: string; refresh_token: string };

// A non-PKCE federated return with no second factor: the server sends it to the login page with the tokens in the query.
export const tokenLanding = (host: 'hosted' | 'web', landed: Landed = signedTokens()) =>
  `${appOrigin}/${host}/signin?${new URLSearchParams({ ...landed, user_state: NEVER_STORED })}`;

// The same return with the tokens in the fragment, as a Simple-mode hand-off sends them.
export const fragmentLanding = (landed: Landed = signedTokens()) =>
  `${appOrigin}/hosted/signin?user_state=${NEVER_STORED}#${new URLSearchParams(landed)}`;
