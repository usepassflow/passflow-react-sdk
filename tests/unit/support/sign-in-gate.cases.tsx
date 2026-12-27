import { Passflow, useAuth, useNavigation, usePassflow } from '@passflow/react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, StrictMode, useContext, useEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PassflowProvider } from '@/components/provider';
import { NavigationContext, type NavigationContextType } from '@/context';
import { claims, credentials, json, page } from './cookie-page';
import { jwt } from './handoff-harness';
import { providerConfig } from './passflow-fixtures';

const askedPage = 'passflow_return_to';
const address = () => location.pathname + location.search + location.hash;
const stored = () => sessionStorage.getItem(askedPage);

let core: Passflow;
let navigation: ReturnType<typeof useNavigation>;
let gate: NavigationContextType['gate'];
let mounts = 0;
const App = () => {
  core = usePassflow();
  navigation = useNavigation();
  gate = useContext(NavigationContext).gate;
  useAuth();
  useEffect(() => {
    mounts += 1;
  }, []);
  return <p>The app</p>;
};

/** Tokens of a later session. */
const laterSession = (sub = 'reader') => {
  const later = { ...claims(), sub, sid: 'session-b', iat: claims().iat + 5 };
  return {
    ...json(),
    access_token: jwt({ ...later, type: 'access', jti: 'access-b', scope: 'openid email offline' }),
    refresh_token: jwt({ ...later, type: 'refresh', jti: 'refresh-b' }),
    id_token: jwt(later),
  };
};

/** Changes the shared storage as another tab would, and lets this one hear of it. */
const inAnotherTab = async (change: (other: Passflow) => unknown) => {
  const before = { ...localStorage };
  const other = new Passflow({ url: providerConfig.url, appId: providerConfig.appId });
  await act(async () => {
    await change(other);
    const after = { ...localStorage };
    for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
      if (before[key] === after[key]) continue;
      const [oldValue, newValue] = [before[key] ?? null, after[key] ?? null];
      window.dispatchEvent(new StorageEvent('storage', { key, oldValue, newValue, storageArea: localStorage }));
    }
  });
  other.dispose();
};

type Options = { signedIn?: boolean; remembered?: string; provider?: Partial<ComponentProps<typeof PassflowProvider>> };

const open = (path: string, { signedIn, remembered, provider }: Options = {}) => {
  mounts = 0;
  const server = page({
    path,
    recordLocation: false,
    settings: { token_delivery: 'json_body', defaults: { redirect: '/from-settings' } },
    provider: { signInRequired: undefined, parseQueryParams: true, navigate: undefined, ...provider },
  });
  server.routes.set('/auth/login', { data: json() });
  server.routes.set('/auth/logout', { data: { status: 'ok' } });
  if (signedIn) {
    const earlier = new Passflow({ url: providerConfig.url, appId: providerConfig.appId });
    earlier.setTokens(json());
    earlier.dispose();
  }
  if (remembered) sessionStorage.setItem(askedPage, remembered);
  const view = render(
    <StrictMode>
      <server.Provider>
        <App />
      </server.Provider>
    </StrictMode>,
  );
  return { ...server, view };
};

const form = () => screen.findByRole('button', { name: 'Sign In' });
const app = () => screen.findByText('The app');
// Core waits a moment before it believes that the shared storage is empty.
const settles = { timeout: 5000 };
const signIn = async () => {
  await form();
  await userEvent.type(screen.getByLabelText('Email'), credentials.email);
  await userEvent.type(screen.getByLabelText('Password'), credentials.password);
  await userEvent.click(screen.getByRole('button', { name: 'Sign In' }));
};
const goBack = () =>
  act(async () => {
    const moved = new Promise((resolve) => window.addEventListener('popstate', resolve, { once: true }));
    history.back();
    await moved;
  });

export function signInGateCases(engine: string) {
  describe(`the sign-in gate, React ${engine}`, () => {
    it('remembers the asked page once under StrictMode, and opens it after a password', async () => {
      open('/notes?id=7#a');
      await form();
      expect(screen.queryByText('The app')).toBeNull();
      expect(address()).toBe('/signin');
      expect(stored()).toBe('/notes?id=7#a');

      const entries = history.length;
      await signIn();
      await app();
      expect(address()).toBe('/notes?id=7#a');
      expect(history.length).toBe(entries);
      expect(stored()).toBeNull();
    });

    it('keeps its own state out of the public navigation hook', async () => {
      open('/notes', { signedIn: true });
      await app();
      expect(gate).toBeDefined();
      expect(navigation).not.toHaveProperty('gate');
    });

    it('a visit to the home page ends there', async () => {
      open('/');
      await form();
      expect(stored()).toBeNull();
      await signIn();
      await app();
      expect(address()).toBe('/');
    });

    it('signed in, the app shows at once', () => {
      open('/notes', { signedIn: true });
      expect(screen.getByText('The app')).toBeInTheDocument();
      expect(address()).toBe('/notes');
    });

    it('signed in on /signin, the remembered page opens', async () => {
      open('/signin', { signedIn: true, remembered: '/notes?id=7#a' });
      await app();
      expect(address()).toBe('/notes?id=7#a');
      expect(stored()).toBeNull();
    });

    it('signed in on /signin with no remembered page, redirectUrl opens', async () => {
      open('/signin', { signedIn: true, provider: { redirectUrl: '/home?tab=1' } });
      await app();
      expect(address()).toBe('/home?tab=1');
    });

    it('a page load at the form with an invitation opens the invitation', async () => {
      open('/signin?invite_token=abc', { signedIn: true });
      await waitFor(() => expect(address()).toBe('/invitation?invite_token=abc'));
      expect(screen.queryByText('The app')).toBeNull();
    });

    it('a sign-out forgets the page, also after the app moved the address by itself', async () => {
      open('/', { signedIn: true });
      await app();
      history.pushState(null, '', '/notes');
      await act(async () => {
        await core.logOut();
      });
      await form();
      expect(address()).toBe('/signin');
      expect(stored()).toBeNull();

      await signIn();
      await app();
      expect(address()).toBe('/');
    });

    it('app code that moves after a sign-out still ends on the form, and its address is not remembered', async () => {
      open('/notes', { signedIn: true });
      await app();
      await act(async () => {
        await core.logOut();
        history.pushState(null, '', '/login');
      });
      await waitFor(() => expect(address()).toBe('/signin'));
      await form();
      expect(stored()).toBeNull();
    });

    it('a session that ends for another reason keeps the page', async () => {
      const { routes } = open('/settings', { signedIn: true });
      await app();
      routes.set('/auth/refresh', { status: 401, data: { error: { id: 'error.auth.refresh', message: 'over', status: 401 } } });
      for (let strike = 0; strike < 3; strike += 1) {
        await act(async () => {
          await core.refreshToken().catch(() => undefined);
        });
      }
      await form();
      expect(stored()).toBe('/settings');
    });

    it('a sign-out and a sign-in in another tab: the form shows, then the app, and no page is remembered', async () => {
      open('/notes', { signedIn: true });
      await app();
      await inAnotherTab((other) => other.logOut());
      await waitFor(() => expect(address()).toBe('/signin'), settles);
      await form();
      expect(stored()).toBeNull();

      await inAnotherTab((other) => other.setTokens(laterSession()));
      await waitFor(() => expect(address()).toBe('/'), settles);
      await app();
    }, 15_000);

    it('a wish to sign in again ends with the session, also when both change in another tab', async () => {
      open('/notes', { signedIn: true });
      await app();
      await act(async () => {
        gate?.signInAgain();
        navigation.navigate({ to: '/signin' });
      });
      await form();
      await goBack();
      await app();
      expect(address()).toBe('/notes');

      await inAnotherTab((other) => other.logOut());
      await waitFor(() => expect(address()).toBe('/signin'), settles);
      await inAnotherTab((other) => other.setTokens(laterSession()));
      await waitFor(() => expect(address()).toBe('/'), settles);
      await app();
    }, 15_000);

    it("another user's session in another tab: the app stays and the remembered page is forgotten", async () => {
      open('/notes', { signedIn: true, remembered: '/old' });
      await app();
      await inAnotherTab((other) => other.setTokens(laterSession('other')));
      await waitFor(() => expect(stored()).toBeNull(), settles);
      await app();
      expect(address()).toBe('/notes');
    }, 15_000);

    it('Back to the form after a sign-in shows the app', async () => {
      open('/signin');
      await signIn();
      await app();
      history.pushState(null, '', '/signin');
      history.pushState(null, '', '/notes');
      await goBack();
      await waitFor(() => expect(address()).toBe('/'));
      expect(screen.getByText('The app')).toBeInTheDocument();
    });

    it('with no appId prop the app id is found and the form shows', async () => {
      const { routes, view } = open('/notes', { provider: { appId: undefined } });
      expect(view.baseElement.textContent).toBe('');
      routes.set('/settings', { data: { login_app: { app_id: providerConfig.appId } } });
      await form();
      expect(stored()).toBe('/notes');
    });

    it('with no appId prop and a session, only the app shows', async () => {
      open('/notes', { signedIn: true, provider: { appId: undefined } }).routes.set('/settings', {
        data: { login_app: { app_id: providerConfig.appId } },
      });
      await app();
      expect(address()).toBe('/notes');
      expect(stored()).toBeNull();
    });

    it('a search for the app id that fails ends on an error, not on a blank page', async () => {
      const { routes } = open('/notes', { provider: { appId: undefined } });
      routes.set('/settings', { status: 500 });
      expect(await screen.findByRole('alert')).toBeInTheDocument();
    });

    it("an app's own ?code= settles and is remembered", async () => {
      open('/coupon?code=X');
      await form();
      expect(stored()).toBe('/coupon?code=X');
    });

    it("an app's own ?code= settles for a signed-in user", async () => {
      open('/coupon?code=X', { signedIn: true });
      await app();
      expect(address()).toBe('/coupon?code=X');
    });

    it('with a prefix the screens move', async () => {
      open('/signin', { provider: { pathPrefix: '/auth' } });
      await form();
      expect(address()).toBe('/auth/signin');
      expect(stored()).toBe('/signin');
    });

    it('a refused return keeps the remembered page and says why', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      open('/?error=access_denied&message=No', { remembered: '/notes' });
      expect(await screen.findByText(/couldn't continue this authentication request/)).toBeInTheDocument();
      expect(address()).toBe('/signin?error=access_denied&message=No');
      expect(stored()).toBe('/notes');
    });
  });

  describe(`the gate is off, React ${engine}`, () => {
    it.each([{ signInRequired: false }, { hostedSession: true }])('%o shows the children signed out', async (provider) => {
      open('/notes?id=7', { provider });
      expect(await app()).toBeInTheDocument();
      expect(address()).toBe('/notes?id=7');
      expect(stored()).toBeNull();
    });
  });
}
