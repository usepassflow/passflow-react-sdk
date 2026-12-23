import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useForgotPassword } from '@/hooks/use-forgot-password';
import { useSignIn } from '@/hooks/use-signin';
import { useSignUp } from '@/hooks/use-signup';
import { calls, credentials, failure, openPage, provider, settings, signedOut } from './support/hosted-page';
import { scenario } from './support/hosted-scenarios';

function useStarts() {
  return { login: useSignIn(), register: useSignUp(), forgot: useForgotPassword(), app: useAppSettings().appSettings };
}

const endpoints = {
  password: '/auth/login',
  registration: '/auth/register',
  passwordless: '/auth/passwordless/start',
  passkey: '/auth/passkey/authenticate/start',
  'security-key': '/auth/webauthn/authenticate/start',
  'passkey registration': '/auth/passkey/register/start',
  'security-key registration': '/auth/webauthn/register/start',
  forgot: '/auth/password/reset',
};

describe(scenario('Start request destinations'), () => {
  for (const method of Object.keys(endpoints) as (keyof typeof endpoints)[]) {
    it.each([location.origin + '/web/keys', 'https://app.example/cb'])(
      method + ' sends only a foreign redirect: %s',
      async (redirect_url) => {
        const net = openPage('/web/signin', '', signedOut);
        const path = endpoints[method];
        // Stop at the first response, before any browser credential ceremony.
        net.endpoints.set(path, failure(400, 'error.invalid_request'));
        const { result } = renderHook(useStarts, { wrapper: provider() });
        await net.releaseSettings({ ...settings(net), security_keys: 'sign_in' });
        await waitFor(() => expect(result.current.app).toBeTruthy());
        const { login, register, forgot } = result.current;
        const password = { ...credentials, redirect_url };
        const registration = { user: credentials, redirect_url };
        const key = { email: credentials.email, relying_party_id: location.hostname, scopes: ['openid'], redirect_url };
        await act(async () => {
          switch (method) {
            case 'password': await login.fetch(password, 'password'); break;
            case 'registration': await register.fetch(registration, 'password'); break;
            case 'passwordless':
              await login.fetch({ email: credentials.email, challenge_type: 'otp', redirect_url }, 'passwordless');
              break;
            case 'passkey':
            case 'security-key': await login.fetch(key, method); break;
            case 'passkey registration': await register.fetch(key, 'passkey'); break;
            case 'security-key registration': await register.fetch(key, 'security-key'); break;
            case 'forgot': await forgot.fetch({ email: credentials.email, redirect_url }); break;
          }
        });
        const requests = calls(net, path);
        expect(requests).toHaveLength(1);
        const body = requests[0]!.body;
        if (redirect_url.startsWith(location.origin)) expect(body).not.toHaveProperty('redirect_url');
        else expect(body.redirect_url).toBe(redirect_url);
      },
    );
  }
});
