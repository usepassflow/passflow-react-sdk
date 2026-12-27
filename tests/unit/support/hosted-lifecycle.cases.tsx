import { act, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Profiler, useContext, useLayoutEffect, type PropsWithChildren } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { PassflowFlow } from '@/components/flow/passflow';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import {
  appId, deferred, factorAnswer, type HttpReply, jwt, writeSlot,
} from '@/components/provider/__tests__/support/federated-harness';
import { googleSettings, installPicker, nativeComplete } from '@/components/provider/__tests__/support/native-picker';
import { PassflowContext } from '@/context';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useAuth } from '@/hooks/use-auth';
import { useAuthLevel } from '@/hooks/use-auth-level';
import { useGoogleNative } from '@/hooks/use-google-native';
import { usePassflow } from '@/hooks/use-passflow';
import { useSignIn } from '@/hooks/use-signin';
import { useSignInEnding } from '@/hooks/use-sign-in-ending';
import { useUser } from '@/hooks/use-user';
import { hostedEntry } from '@/utils/hosted-entry';
import {
  accepted, calls, credentials, failure, infoPath, openPage, person, provider, rebuiltSettings, settings, signedOut,
} from './hosted-page';
import { scenario } from './hosted-scenarios';

// Core shares an unfinished factor across instances for the lifetime of one document.
let lastCore: ReturnType<typeof usePassflow> | undefined;
afterEach(() => {
  lastCore?.twoFactor.clearPartialAuthState();
  lastCore = undefined;
});

function usePage() {
  const core = usePassflow();
  useLayoutEffect(() => { lastCore = core; }, [core]);
  const auth = useAuth();
  const user = useUser();
  const hosted = useContext(PassflowContext)?.hosted;
  const { appSettings: app, scopes } = useAppSettings();
  const entry = hosted && hostedEntry({
    landing: hosted.landing.kind,
    session: hosted.pageSession?.status ?? 'loading',
    hasUrlError: false, target: 'none', promptLogin: false, hasInviteToken: false,
  });
  return { core, auth, user, entry, app, scopes, landing: hosted?.landing.kind };
}

const mount = (props: Parameters<typeof provider>[0] = {}) => {
  const history: { entry?: string; signedIn: boolean; authenticated: boolean; loading: boolean; id?: string }[] = [];
  const view = renderHook(() => {
    const page = usePage();
    useLayoutEffect(() => {
      history.push({
        entry: page.entry, signedIn: page.auth.isSignedIn, authenticated: page.auth.isAuthenticated(),
        loading: page.auth.isSessionLoading, id: page.user.id,
      });
    });
    return page;
  }, { wrapper: provider(props) });
  return { ...view, history };
};

// Following a parent ends the page. Run this case in its own test module.
export function hostedParentExchange(version: string) {
  describe(scenario('Supported calls only') + ' · React ' + version, () => {
    it(scenario('Read boundaries') + ': a parent exchanges without reading the account', async () => {
      const net = openPage('/web/signin', '?appid=' + appId + '&parent_challenge_id=p');
      const destination = 'https://rp.example/cb?code=done';
      net.endpoints.set('/oidc/requests/p', { data: { request_id: 'p', redirect_uri: 'https://rp.example/cb' } });
      net.endpoints.set('/auth/session/exchange', { data: { redirect_url: destination } });
      mount();
      await net.releaseSettings(settings(net));
      await waitFor(() => expect(net.forwards).toEqual([destination]));
      expect(calls(net, infoPath)).toEqual([]);
    });
  });
}

export function hostedLifecycle(version: string) {
  describe(scenario('Supported calls only') + ' · React ' + version, () => {
    it(scenario('URL tokens are inert') + ' on both the original and rebuilt instance', async () => {
      const token = jwt({ type: 'access', sub: 'url-user', aud: [appId] });
      const net = openPage('/web/signin', '?access_token=' + token, signedOut);
      const { result, history } = mount();
      await waitFor(() => expect(result.current.entry).toBe('form'));
      const first = result.current.core;
      expect(first.hostedSession?.state.status).toBe('signed-out');
      expect((await first.getTokens(false))?.access_token).toBeUndefined();
      await net.releaseSettings(rebuiltSettings(net));
      await waitFor(() => expect(result.current.core).not.toBe(first));
      await waitFor(() => expect(result.current.core.hostedSession?.state.status).toBe('signed-out'));
      expect((await result.current.core.getTokens(false))?.access_token).toBeUndefined();
      expect(history.some((state) => state.signedIn || state.authenticated || state.id)).toBe(false);
      expect(net.forwards).toEqual([]);
    });

    it(scenario('Read boundaries') + ' and ' + scenario('Auth transitions') + ': one read per instance without a false sign-out', async () => {
      const initial = deferred<HttpReply>();
      const net = openPage('/web/signin', '', initial.promise);
      const { result, rerender, history } = mount();
      const first = result.current.core;
      expect(result.current.auth.isSessionLoading).toBe(true);
      rerender();
      await waitFor(() => expect(calls(net, infoPath)).toHaveLength(1));
      await act(async () => { initial.resolve(person()); });
      await waitFor(() => expect(result.current.auth.isSignedIn).toBe(true));
      const next = deferred<HttpReply>();
      net.endpoints.set(infoPath, next.promise);
      await net.releaseSettings(rebuiltSettings(net));
      await waitFor(() => expect(result.current.core).not.toBe(first));
      await waitFor(() => expect(calls(net, infoPath)).toHaveLength(2));
      expect(result.current.auth.isSessionLoading).toBe(true);
      await act(async () => { next.resolve(person()); });
      await waitFor(() => expect(result.current.auth.isSessionLoading).toBe(false));
      rerender();
      expect(result.current.auth.isSignedIn).toBe(true);
      expect(result.current.auth.isAuthenticated()).toBe(true);
      expect(history.filter((s) => !s.loading && (!s.signedIn || !s.authenticated))).toEqual([]);
      expect(history.map((s) => s.entry)).not.toContain('form');
      expect(calls(net, infoPath)).toHaveLength(2);
    });

    it(scenario('Identity projection') + ': never renders the previous instance’s level after replacement', async () => {
      const net = openPage('/web/bank-lock', '', person('first', '3'));
      const next = deferred<HttpReply>();
      const renders: { core: ReturnType<typeof usePassflow>; level: number }[] = [];
      const { result } = renderHook(() => {
        const { core } = usePage();
        const level = useAuthLevel().value;
        renders.push({ core, level });
        return { core, level };
      }, { wrapper: provider() });
      await waitFor(() => expect(result.current.level).toBe(3));
      const first = result.current.core;
      net.endpoints.set(infoPath, next.promise);
      await net.releaseSettings(rebuiltSettings(net));
      await waitFor(() => expect(result.current.core).not.toBe(first));
      await waitFor(() => expect(calls(net, infoPath)).toHaveLength(2));
      expect(result.current.level).toBe(0);
      await act(async () => { next.resolve(person('second', '1')); });
      await waitFor(() => expect(result.current.level).toBe(1));
      const replacementLevels = renders.filter(({ core }) => core !== first).map(({ level }) => level);
      expect(replacementLevels[0]).toBe(0);
      expect(replacementLevels).not.toContain(3);
    });

    it.each([403, 500])(scenario('Auth transitions') + ': exposes %s until retry resolves', async (status) => {
      const net = openPage('/web/signin', '', failure(status));
      const { result } = mount();
      await net.releaseSettings(settings(net));
      await waitFor(() => expect(result.current.auth.sessionError?.status).toBe(status));
      expect(result.current.auth.isSessionLoading).toBe(false);
      expect(result.current.entry).toBe('session-error');
      const retry = deferred<HttpReply>();
      net.endpoints.set(infoPath, retry.promise);
      act(() => result.current.auth.retrySession());
      await waitFor(() => expect(result.current.auth.isSessionLoading).toBe(true));
      await act(async () => { retry.resolve(person()); });
      await waitFor(() => expect(result.current.entry).toBe('finish'));
      expect(result.current.auth.sessionError).toBeUndefined();
      expect(result.current.auth.isSignedIn).toBe(true);
      expect(calls(net, infoPath)).toHaveLength(2);
      expect(net.forwards).toEqual([]);
    });

    it(scenario('Auth transitions') + ': retry is inert without the option', async () => {
      const net = openPage('/web/signin', '', person(), false);
      const { result } = mount({ hostedSession: undefined, signInRequired: false });
      await net.releaseSettings(settings(net));
      act(() => result.current.auth.retrySession());
      expect(result.current.auth.isSessionLoading).toBe(false);
      expect(result.current.auth.sessionError).toBeUndefined();
      expect(result.current.core.hostedSession).toBeUndefined();
      expect(calls(net, infoPath)).toEqual([]);
    });

    it.each(['/oidc/device', '/oidc/device/', '/x/oidc/device'])(scenario('Read boundaries') + ': a device page at %s does not read or wait', async (pathname) => {
      const net = openPage(pathname, '?user_code=WDJB-MJHT');
      const { result } = mount();
      await net.releaseSettings(rebuiltSettings(net));
      await waitFor(() => expect(result.current.app).toBeTruthy());
      expect(result.current.auth.isSessionLoading).toBe(false);
      expect(calls(net, infoPath)).toEqual([]);
    });

    it.each(['exchange', 'factor'] as const)(scenario('Landing across settings') + ' during the %s never offers a form', async (stage) => {
      const net = openPage('/web/signin', '?code=one&user_state=state&appid=' + appId, person('older'));
      writeSlot();
      const moves: string[] = [];
      const { result, history } = mount({
        twoFactorVerifyPath: '/web/two-factor-verify', navigate: ({ to }) => { moves.push(to); },
      });
      await waitFor(() => expect(calls(net, '/auth/pkce_exchange')).toHaveLength(1));
      const first = result.current.core;
      if (stage === 'factor') {
        await net.releaseExchange(factorAnswer());
        await waitFor(() => expect(moves).toContain('/web/two-factor-verify'));
      }
      const late = { ...rebuiltSettings(net), pkce_enabled: true };
      await net.releaseSettings(late);
      expect(result.current.core).toBe(first);
      expect(calls(net, infoPath)).toEqual([]);
      expect(result.current.user.id).toBeUndefined();
      if (stage === 'exchange') {
        const landingRead = deferred<HttpReply>();
        net.endpoints.set(infoPath, landingRead.promise);
        await net.releaseExchange(accepted.data);
        await waitFor(() => expect(calls(net, infoPath)).toHaveLength(1));
        expect(result.current.entry).not.toBe('finish');
        expect(net.forwards).toEqual([]);
        const currentRead = deferred<HttpReply>();
        net.endpoints.set(infoPath, currentRead.promise);
        await act(async () => { landingRead.resolve(person('new-user')); });
        await waitFor(() => expect(result.current.core).not.toBe(first));
        await waitFor(() => expect(calls(net, infoPath)).toHaveLength(2));
        expect(net.forwards).toEqual([]);
        await act(async () => { currentRead.resolve(person('new-user')); });
        await waitFor(() => expect(result.current.entry).toBe('finish'));
        expect(result.current.scopes).toEqual(late.defaults.scopes);
      } else {
        expect(result.current.core.isTwoFactorVerificationRequired()).toBe(true);
        net.endpoints.set('/auth/2fa/verify', accepted);
        net.endpoints.set('/v2/auth/2fa/verify', accepted);
        net.endpoints.set(infoPath, person('new-user'));
        await act(async () => { await result.current.core.verifyTwoFactor('123456'); });
        expect(result.current.core.isTwoFactorVerificationRequired()).toBe(false);
        // The core call alone does not end the flow’s pending landing.
        expect(result.current.core).toBe(first);
      }
      await waitFor(() => expect(result.current.user.id).toBe('new-user'));
      expect(result.current.auth.isSignedIn).toBe(true);
      expect(history.map((s) => s.entry)).not.toContain('form');
      expect(history.map((s) => s.id)).not.toContain('older');
      expect(calls(net, '/auth/pkce_exchange')).toHaveLength(1);
    });

    it(scenario('Landing across settings') + ': the flow finishes the factor once and applies the late scopes', async () => {
      const target = new URL('/web/bank-lock?keep=one', window.location.origin).href;
      const query = new URLSearchParams({ code: 'one', user_state: 'state', appid: appId, redirectto: target });
      const net = openPage('/web/signin', '?' + query, person('older'));
      writeSlot();
      net.endpoints.set('/auth/2fa/enrollment', { data: { enrollment: 'verify', totp_digits: 6 } });
      net.endpoints.set('/v2/auth/2fa/challenge', {
        data: {
          challenge_id: 'federated-factor', method: 'totp', suggested_method: 'totp', totp_digits: 6,
          alternative_methods: ['recovery_codes'], expires_at: new Date(Date.now() + 300_000).toISOString(),
        },
      });
      const verify = '/auth/2fa/verify';
      net.endpoints.set(verify, accepted);
      const Provider = provider();
      const ids: (string | undefined)[] = [];
      const user = userEvent.setup();
      let showedForm = false;
      const recordScreen = () => {
        if (document.getElementById('email_or_username')) showedForm = true;
      };
      const { result, rerender } = renderHook(() => {
        const page = usePage();
        ids.push(page.user.id);
        return page;
      }, {
        wrapper: ({ children }: PropsWithChildren) => (
          <Provider>
            <Profiler id='landing' onRender={recordScreen}>
              <PassflowFlow pathPrefix='/web' federatedLanding='login-page' />
            </Profiler>
            {children}
          </Provider>
        ),
      });
      await waitFor(() => expect(calls(net, '/auth/pkce_exchange')).toHaveLength(1));
      const first = result.current.core;
      await net.releaseExchange(factorAnswer());
      await waitFor(() => expect(first.isTwoFactorVerificationRequired()).toBe(true));
      const late = { ...rebuiltSettings(net), pkce_enabled: true };
      await net.releaseSettings(late);
      const code = await screen.findByRole('textbox', { name: 'Verification code' });
      expect(result.current.core).toBe(first);
      expect(calls(net, infoPath)).toEqual([]);
      expect(net.forwards).toEqual([]);
      expect(document.querySelector('#email_or_username')).toBeNull();

      const confirmed = deferred<HttpReply>();
      net.endpoints.set(infoPath, confirmed.promise);
      await user.type(code, '123456');
      await waitFor(() => expect(calls(net, verify)).toHaveLength(1));
      await waitFor(() => expect(calls(net, infoPath)).toHaveLength(1));
      expect(net.forwards).toEqual([]);
      net.endpoints.set(infoPath, person('new-user', '2'));
      await act(async () => { confirmed.resolve(person('new-user', '2')); });
      await waitFor(() => expect(result.current.core).not.toBe(first));
      await waitFor(() => expect(result.current.user.id).toBe('new-user'));
      await waitFor(() => expect(net.forwards).toEqual([target]));
      rerender();
      expect(result.current.scopes).toEqual(late.defaults.scopes);
      expect(result.current.auth.isAuthenticated()).toBe(true);
      expect(ids).not.toContain('older');
      expect(showedForm).toBe(false);
      expect(calls(net, infoPath)).toHaveLength(2);
      expect(calls(net, '/auth/pkce_exchange')).toHaveLength(1);
      expect(calls(net, verify)).toHaveLength(1);
      expect(net.forwards).toEqual([target]);
    });

    it(scenario('Pending identity') + ': an email landing cannot expose the older person', async () => {
      const net = openPage('/web/signin', '#challenge_id=challenge&email_verification_required=true', person('older'));
      const { result, history } = mount();
      await net.releaseSettings(rebuiltSettings(net));
      await waitFor(() => expect(result.current.landing).toBe('email-code'));
      expect(result.current.user.id).toBeUndefined();
      expect(history.map((s) => s.id)).not.toContain('older');
      expect(calls(net, infoPath)).toEqual([]);
    });

    for (const operation of ['password', 'automatic picker'] as const) {
      it.each(['success', 'error', 'already signed in'] as const)(
        scenario('Completion across replacement') + ': ' + operation + ' with %s',
        async (outcome) => {
          const net = openPage('/web/signin', '', signedOut);
          localStorage.setItem('passflow_last_sign_in_method_' + appId, 'google');
          const picker = installPicker(net);
          try {
            const answer = deferred<HttpReply>();
            const path = operation === 'password' ? '/auth/login' : nativeComplete;
            net.endpoints.set(path, answer.promise);
            const app = { ...googleSettings(net), pkce_enabled: false };
            let id = appId;
            const wrapper = ({ children }: PropsWithChildren) => (
              <PassflowProvider url={location.origin} appId={id} googleNative hostedSession parseQueryParams={false}>
                {children}
              </PassflowProvider>
            );
            const { result, rerender } = renderHook(() => ({
              ...usePage(), signIn: useSignIn(), google: useGoogleNative(), ...useSignInEnding(),
            }), { wrapper });
            await net.releaseSettings(app);
            await waitFor(() => expect(result.current.entry).toBe('form'));
            if (operation !== 'password') await waitFor(() => expect(result.current.google.autoAvailable).toBe(true));
            const first = result.current.core;
            const finish = result.current.finishSignIn;
            let pending!: Promise<unknown>;
            act(() => {
              pending = operation === 'password'
                ? result.current.signIn.fetch(credentials, 'password')
                : result.current.google.autoSignIn(new AbortController().signal).then((r) => r.status);
            });
            await waitFor(() => expect(calls(net, path)).toHaveLength(1));
            id = 'next-app';
            net.endpoints.set('/app/settings', { data: { ...app, id } });
            net.endpoints.set(infoPath, outcome === 'already signed in' ? person() : signedOut);
            rerender();
            await waitFor(() => expect(result.current.core).not.toBe(first));
            await waitFor(() => expect(result.current.core.hostedSession?.state.status).toBe(
              outcome === 'already signed in' ? 'signed-in' : 'signed-out',
            ));
            net.endpoints.set(infoPath, person());
            await act(async () => {
              answer.resolve(accepted);
              expect(await pending).toBe('signed-in');
            });
            const before = calls(net, infoPath).length;
            const read = deferred<HttpReply>();
            net.endpoints.set(infoPath, read.promise);
            await act(() => finish());
            if (outcome !== 'already signed in') {
              await waitFor(() => expect(calls(net, infoPath)).toHaveLength(before + 1));
              expect(result.current.ending).toBe('checking');
              await act(async () => { read.resolve(outcome === 'success' ? person() : failure(500)); });
            }
            await waitFor(() => expect(result.current.ending).toBe(outcome === 'error' ? 'session-error' : 'signed-in'));
            expect(calls(net, infoPath)).toHaveLength(before + Number(outcome !== 'already signed in'));
            if (outcome === 'error') {
              net.endpoints.set(infoPath, person());
              act(() => result.current.retry());
              await waitFor(() => expect(result.current.ending).toBe('signed-in'));
              expect(calls(net, infoPath)).toHaveLength(before + 2);
            }
            expect(result.current.core.isAuthenticated()).toBe(true);
          } finally {
            picker.restore();
          }
        },
      );
    }
  });
}
