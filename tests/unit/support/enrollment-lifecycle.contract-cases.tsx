import { PassflowEvent } from '@passflow/core';
import { act, renderHook, waitFor } from '@testing-library/react';
import React, { type ComponentProps, type PropsWithChildren, useEffect, useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PassflowProvider } from '@/components/provider/passflow-provider';
import { useAuth } from '@/hooks/use-auth';
import { useLogout } from '@/hooks/use-logout';
import { usePassflow } from '@/hooks/use-passflow';
import { useAppSettings } from '@/hooks/use-app-settings';
import { useTwoFactorEnrollment } from '@/hooks/use-two-factor-enrollment';
import {
  authTokens, type HttpReply, installLandingEnvironment, jwt, type Network,
} from '../../../src/components/provider/__tests__/support/federated-harness';

// Non-visual public hook outputs over real provider/core and a stubbed HTTP boundary.
// No SDK method is replaced, and no mock calls or private store data are asserted.
export function enrollmentLifecycleCases(engine: 'default' | '18.3.1') {
  describe(`TEST-H1 REQ-1 REQ-6 REQ-11 REQ-13 enrollment lifecycle, React ${engine}`, () => {
    let network: Network | undefined;
    afterEach(() => {
      network?.restore();
      network = undefined;
    });

    function setup(pending = true) {
      network = installLandingEnvironment({ pathname: '/web/two-factor-verify', search: '' });
      if (pending) {
        window.history.replaceState(null, '', '/web/two-factor-verify#tfa_token=' +
          jwt({ type: 'tfa', challenge_id: 'lifecycle-contract-factor' }));
      }
      network.endpoints.set('/auth/2fa/enrollment', {
        status: 501,
        data: { error: { id: 'error.not.implemented', status: 501, message: 'Not supported' } },
      });
      return network;
    }

    function wrapper({ children }: PropsWithChildren) {
      return (
        <React.StrictMode>
          <PassflowProvider appId='enrollment-contract-app' url='https://auth.example.com' navigate={() => {}} signInRequired={false}>
            {children}
          </PassflowProvider>
        </React.StrictMode>
      );
    }

    it('reads pending enrollment once under committed StrictMode and exposes unavailable for 501', async () => {
      if (engine !== 'default') expect(React.version).toBe(engine);
      const http = setup();
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen).toEqual({ kind: 'unavailable' }));
      // Flush committed effects before checking for duplicate HTTP requests.
      await act(async () => {});
      expect(http.requests.filter((request) => request.path.startsWith('/auth/2fa/'))
        .map((request) => ({ path: request.path, method: request.method.toUpperCase() })))
        .toEqual([{ path: '/auth/2fa/enrollment', method: 'GET' }]);
    });

    it('read remains usable after the one-time mount read; any 401 overrides not_enabled', async () => {
      const http = setup();
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen.kind).toBe('unavailable'));
      http.endpoints.set('/auth/2fa/enrollment', {
        status: 401,
        data: { error: { id: 'error.2fa.not_enabled', status: 401, message: 'Translated server text' } },
      });
      await act(async () => { await result.current.read(); });
      expect(result.current.screen).toEqual({
        kind: 'ended', message: 'Your sign-in has ended. Sign in again.',
      });
      expect(http.requests.filter((request) => request.path === '/auth/2fa/enrollment')).toHaveLength(2);
    });

    it('REQ-1 the masked account name in the enrollment answer reaches the verify screen', async () => {
      const http = setup();
      http.endpoints.set('/auth/2fa/enrollment', {
        status: 200,
        data: { enrollment: 'verify', account_hint: 'h***@example.com' },
      });
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen.kind).toBe('verify'));
      expect(result.current.screen).toMatchObject({ kind: 'verify', accountHint: 'h***@example.com' });
    });

    it('REQ-1 the verify screen carries no account name when the enrollment answer sends none', async () => {
      const http = setup();
      http.endpoints.set('/auth/2fa/enrollment', { status: 200, data: { enrollment: 'verify' } });
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen.kind).toBe('verify'));
      expect((result.current.screen as { accountHint?: string }).accountHint).toBeUndefined();
    });

    it('an invitation refused by the verify after a direct setup ends the sign-in with its fixed text', async () => {
      const http = setup();
      http.endpoints.set('/auth/2fa/enrollment', { status: 200, data: { enrollment: 'direct' } });
      http.endpoints.set('/auth/2fa/setup/begin', { status: 200, data: { secret: 'JBSWY3DPEHPK3PXP', qr_code: '', totp_digits: 6 } });
      http.endpoints.set('/auth/2fa/setup/confirm', { status: 200, data: { enabled: true, recovery_codes: [] } });
      http.endpoints.set('/auth/2fa/verify', {
        status: 400,
        data: { error: { id: 'error.api.invite.archived', status: 400, message: 'Translated server text' } },
      });
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen.kind).toBe('direct'));
      await act(async () => { await result.current.begin(); });
      await act(async () => { await result.current.confirm('123456'); });
      expect(result.current.screen).toEqual({
        kind: 'ended', message: 'This invitation link is invalid or has expired.', invitationRefused: true,
      });
    });

    it('preserves the legacy verify screen without querying enrollment when no pending sign-in exists', async () => {
      const http = setup(false);
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen).toEqual({ kind: 'verify' }));
      await act(async () => {});
      expect(http.requests.filter((request) => request.path.startsWith('/auth/2fa/'))).toEqual([]);
    });

    for (const [type, message] of [
      ['expired', 'Your sign-in has ended. Sign in again.'],
      ['rate_limited', 'Too many attempts. Sign in again later.'],
    ] as const) {
      it(`REQ-6 REQ-12 public end(${type}) exposes the decided terminal message`, async () => {
        const http = setup(false);
        const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
        await http.releaseSettings();
        await waitFor(() => expect(result.current.screen.kind).toBe('verify'));
        await act(async () => { result.current.end(type); });
        expect(result.current.screen).toEqual({ kind: 'ended', message });
      });
    }

    it('REQ-3 public complete exposes finished rather than blanking after a completed form', async () => {
      const http = setup(false);
      const { result } = renderHook(() => useTwoFactorEnrollment({}), { wrapper });
      await http.releaseSettings();
      await waitFor(() => expect(result.current.screen.kind).toBe('verify'));
      await act(async () => { result.current.complete(); });
      expect(result.current.screen).toEqual({ kind: 'finished' });
    });

    describe('one code sets up the app and finishes the sign-in', () => {
      const savedMessage = 'Your setup is saved. Sign in again.';
      const codes = ['A1B2-C3D4', 'E5F6-G7H8'];
      const completed = (fields: object = {}) =>
        ({ status: 200, data: { enabled: true, recovery_codes: codes, login_completed: true, ...fields } });
      const signedOut = {
        status: 401,
        data: { error: { id: 'error.api.hosted_session.required', status: 401, message: 'Sign in first.' } },
      };
      const person = { data: {
        sub: 'reader', acr: '2', amr: ['pwd', 'otp'], methods: ['password'], auth_time: Math.floor(Date.now() / 1000),
        expires_at: 4102444800, app_id: 'enrollment-contract-app',
      } };

      /** The hosted login page takes the pending sign-in from the address only after its first effects. */
      function WhenPending({ children }: PropsWithChildren) {
        const isPending = useRef(false);
        isPending.current ||= usePassflow().isTwoFactorVerificationRequired();
        return isPending.current ? children : null;
      }

      /** The hook at the code step, with what the app sees of the sign-in: its session, its events and its end. */
      async function atCodeStep(
        answer: { status: number; data: unknown },
        provider: Partial<ComponentProps<typeof PassflowProvider>> = {},
        settingsArrive = true,
      ) {
        const http = setup();
        http.endpoints.set('/auth/2fa/enrollment', { status: 200, data: { enrollment: 'direct' } });
        http.endpoints.set('/auth/2fa/setup/begin', { status: 200, data: { secret: 'JBSWY3DPEHPK3PXP', qr_code: '', totp_digits: 6 } });
        http.endpoints.set('/auth/session/info', signedOut);
        http.endpoints.set('/auth/2fa/setup/confirm', () => {
          http.endpoints.set('/auth/session/info', person);
          return answer;
        });
        const seen = { signIns: 0, finished: 0 };
        const shown = { flow: true };
        let flow: ReturnType<typeof useTwoFactorEnrollment> | undefined;
        const Flow = () => {
          flow = useTwoFactorEnrollment({ onFinished: () => { seen.finished += 1; } });
          return null;
        };
        // The app around the flow: it stays when the user leaves the flow.
        const view = renderHook(() => {
          const core = usePassflow();
          const { appSettings } = useAppSettings();
          useEffect(() => {
            const subscriber = { onAuthChange: () => { seen.signIns += 1; } };
            core.subscribe(subscriber, [PassflowEvent.SignIn]);
            return () => core.unsubscribe(subscriber);
          }, [core]);
          return { core, appSettings, logout: useLogout(), isSignedIn: useAuth().isSignedIn };
        }, {
          wrapper: ({ children }: PropsWithChildren) => (
            <React.StrictMode>
              <PassflowProvider appId='enrollment-contract-app' url='https://auth.example.com' navigate={() => {}}
                signInRequired={false} {...provider}>
                {shown.flow && <WhenPending><Flow /></WhenPending>}
                {children}
              </PassflowProvider>
            </React.StrictMode>
          ),
        });
        if (settingsArrive) await http.releaseSettings();
        view.rerender();
        await waitFor(() => expect(flow?.screen.kind).toBe('direct'));
        await act(async () => { await flow!.begin(); });
        const screen = () => flow!.screen;
        const sent = (path: string) => http.requests.filter((request) => request.path === path);
        return {
          ...view, http, seen, screen, sent,
          // Not awaited: with codes the confirm ends only after Continue.
          confirm: () => act(async () => { void flow!.confirm('123456'); }),
          finish: () => act(async () => { await flow!.finish(); }),
          leave: () => act(async () => { shown.flow = false; view.rerender(); }),
          expectCodes: () => waitFor(() => expect(screen()).toMatchObject({ kind: 'direct', step: 'codes', codes, busy: false })),
        };
      }

      const deliveries = [
        ['tokens', {}, () => authTokens()],
        ['cookies', {}, () => ({ token_delivery: 'cookie', id_token: authTokens().id_token })],
        ['the hosted session', { hostedSession: true, url: window.location.origin }, () => ({ hosted_session: true })],
      ] satisfies Array<[string, Partial<ComponentProps<typeof PassflowProvider>>, () => object]>;

      for (const [name, provider, session] of deliveries) {
        it(`${name}: nobody is signed in before Continue, and Continue sends no second code`, async () => {
          const page = await atCodeStep(completed(session()), provider);
          await page.confirm();
          await page.expectCodes();
          expect(page.result.current.isSignedIn).toBe(false);
          // In a cookie app the browser has the session with the answer: core stores its state at once.
          expect(page.result.current.core.isAuthenticated()).toBe(name === 'cookies');
          expect(page.seen).toEqual({ signIns: 0, finished: 0 });

          await page.finish();
          await waitFor(() => expect(page.screen()).toEqual({ kind: 'finished' }));
          await waitFor(() => expect(page.result.current.isSignedIn).toBe(true));
          expect(page.seen).toEqual({ signIns: 1, finished: 1 });
          expect(page.sent('/auth/2fa/setup/confirm').map(({ body }) => body)).toEqual([
            expect.objectContaining({ code: '123456', complete_login: true }),
          ]);
          expect(page.sent('/auth/2fa/verify')).toEqual([]);
        });

        it(`${name}: six minutes on the codes do not lose the sign-in`, async () => {
          const page = await atCodeStep(completed(session()), provider);
          await page.confirm();
          await page.expectCodes();
          const later = Date.now() + 360_000;
          vi.spyOn(Date, 'now').mockImplementation(() => later);
          await act(async () => { page.rerender(); });
          await page.expectCodes();

          await page.finish();
          await waitFor(() => expect(page.screen()).toEqual({ kind: 'finished' }));
          await waitFor(() => expect(page.result.current.isSignedIn).toBe(true));
          expect(page.seen.finished).toBe(1);
        });

        // Settings with scopes of their own give the provider a new core instance. The hosted login page waits with it.
        const isHosted = provider.hostedSession === true;
        it(`${name}: settings that arrive during the codes ${isHosted ? 'keep the sign-in' : 'end in a new sign-in'}`, async () => {
          const page = await atCodeStep(completed(session()), provider, false);
          await page.confirm();
          await page.expectCodes();
          const waiting = page.result.current.core;
          await page.http.releaseSettings({ ...page.http.settingsData, defaults: { scopes: ['openid', 'email', 'offline'] } });
          await waitFor(() => expect(page.result.current.appSettings).toBeTruthy());
          expect(page.result.current.core === waiting).toBe(isHosted);
          await page.expectCodes();

          await page.finish();
          await waitFor(() => expect(page.screen()).toEqual(isHosted ? { kind: 'finished' } : { kind: 'ended', message: savedMessage }));
          await waitFor(() => expect(page.result.current.isSignedIn).toBe(isHosted));
        });
      }

      for (const [name, fields] of [
        ['no codes', { recovery_codes: null }],
        ['an app that was set up meanwhile', { enabled: false, recovery_codes: null }],
      ] as const) {
        it(`an answer with ${name} finishes at once`, async () => {
          const page = await atCodeStep(completed({ ...authTokens(), ...fields }));
          await page.confirm();
          await waitFor(() => expect(page.screen()).toEqual({ kind: 'finished' }));
          expect(page.seen).toEqual({ signIns: 1, finished: 1 });
          expect(page.sent('/auth/2fa/verify')).toEqual([]);
        });
      }

      // Core finishes the sign-in before it shows the codes, so what fails there comes first.
      for (const [name, session] of [
        ['a code that cannot be exchanged', { code: 'one-time' }],
        ['a cookie answer with no cookies', { token_delivery: 'cookie', cookies: [], id_token: authTokens().id_token }],
      ] as const) {
        it(`${name}: the codes of the saved setup show, and Continue asks for a new sign-in`, async () => {
          const page = await atCodeStep(completed(session));
          await page.confirm();
          await page.expectCodes();
          await page.finish();
          expect(page.screen()).toEqual({ kind: 'ended', message: savedMessage });
          expect(page.result.current.isSignedIn).toBe(false);
          expect(page.seen).toEqual({ signIns: 0, finished: 0 });
          expect(page.sent('/auth/2fa/setup/confirm')).toHaveLength(1);
          expect(page.sent('/auth/2fa/verify')).toEqual([]);
        });
      }

      it('a saved setup with no codes whose sign-in fails asks for a new sign-in at once', async () => {
        const page = await atCodeStep(completed({ code: 'one-time', recovery_codes: null }));
        await page.confirm();
        await waitFor(() => expect(page.screen()).toEqual({ kind: 'ended', message: savedMessage }));
      });

      it('an answer with no codes that leaves the sign-in pending is verified with the same code', async () => {
        const page = await atCodeStep(completed({ enabled: false, recovery_codes: null, login_completed: undefined }));
        page.http.endpoints.set('/auth/2fa/verify', { data: authTokens() });
        await page.confirm();
        await waitFor(() => expect(page.screen()).toEqual({ kind: 'finished' }));
        expect(page.sent('/auth/2fa/verify').map(({ body }) => body)).toEqual([expect.objectContaining({ code: '123456' })]);
      });

      for (const [name, provider, session] of deliveries) {
        const isCookie = name === 'cookies';
        for (const when of ['the codes', 'the confirm request'] as const) {
          it(`${name}: leaving during ${when} ${isCookie ? 'ends signed in' : 'signs nobody in'}`, async () => {
            const page = await atCodeStep(completed(session()), provider);
            const answer = Promise.withResolvers<HttpReply>();
            if (when === 'the confirm request') page.http.endpoints.set('/auth/2fa/setup/confirm', answer.promise);
            await page.confirm();
            if (when === 'the codes') await page.expectCodes();
            await page.leave();
            await act(async () => { answer.resolve(completed(session())); });
            await waitFor(() => expect(page.seen).toEqual({
              signIns: isCookie ? 1 : 0, finished: isCookie && when === 'the confirm request' ? 1 : 0,
            }));
            expect(page.result.current.isSignedIn).toBe(isCookie);
            expect(page.result.current.core.isAuthenticated()).toBe(isCookie);
          });
        }
      }

      it('a cookie app: leaving after a sign-out during the codes stays signed out', async () => {
        const page = await atCodeStep(completed(deliveries[1]![2]()));
        page.http.endpoints.set('/auth/logout', { data: {} });
        await page.confirm();
        await page.expectCodes();
        await act(async () => { expect(await page.result.current.logout.fetch()).toBe(true); });
        await page.leave();
        expect(page.result.current.core.isAuthenticated()).toBe(false);
        expect(page.seen).toEqual({ signIns: 0, finished: 0 });
      });

      // The hosted login page has no sign-out of its own: core sends no event for one there.
      for (const [name, provider, session] of deliveries.slice(0, 2)) it(`${name}: a sign-out during the codes ends the sign-in`, async () => {
        const page = await atCodeStep(completed(session()), provider);
        for (const path of ['/user/logout', '/auth/logout']) page.http.endpoints.set(path, { data: {} });
        await page.confirm();
        await page.expectCodes();
        await act(async () => { expect(await page.result.current.logout.fetch()).toBe(true); });
        await waitFor(() => expect(page.screen()).toEqual({ kind: 'ended', message: savedMessage }));
        await page.finish();
        expect(page.result.current.core.isAuthenticated()).toBe(false);
        expect(page.seen).toEqual({ signIns: 0, finished: 0 });
        expect(page.sent('/auth/2fa/verify')).toEqual([]);
      });

      it('another sign-in during the codes makes Continue say that the setup is saved', async () => {
        const page = await atCodeStep(completed(authTokens()));
        await page.confirm();
        await page.expectCodes();
        page.http.endpoints.set('/auth/login', { data: authTokens() });
        await act(async () => { await page.result.current.core.signIn({ email: 'other@example.com', password: 'pw' }); });
        await page.finish();
        await waitFor(() => expect(page.screen()).toEqual({ kind: 'ended', message: savedMessage }));
        expect(page.seen.finished).toBe(0);
      });

      it('an invitation refused by the confirm ends the sign-in with its own text', async () => {
        const page = await atCodeStep({
          status: 400, data: { error: { id: 'error.api.invite.archived', status: 400, message: 'Translated server text' } },
        });
        await page.confirm();
        await waitFor(() => expect(page.screen()).toEqual({
          kind: 'ended', message: 'This invitation link is invalid or has expired.', invitationRefused: true,
        }));
      });
    });
  });
}
