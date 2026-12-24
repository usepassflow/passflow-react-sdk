import { expect, test } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import {
  address,
  checkPath,
  expectDestination,
  expectSignedIn,
  expectStopped,
  failure,
  foreign,
  infoPath,
  invite,
  joined as joinedAddress,
  joinPath,
  mockHosted,
  mount,
  watchFor,
} from './hosted-page.helpers';
import { waitForRequestsSoFar } from './network.helpers';

const refusal = 'This app does not allow the address it was asked to return to. Contact your administrator.';
const sessions = [
  { name: 'live', account: 'original' },
  { name: 'over', account: null },
  { name: 'unreadable', account: 500 },
] as const;

// Change the session at the server only once the join has reached it:
// the session check before accepting must still see the original person.
for (const session of sessions) {
  for (const target of ['none', 'refused', 'unusable', 'accepted', 'retry then refused'] as const) {
    test(`After joining with the session ${session.name}, return address: ${target}`, async ({ page }) => {
      const server = await mockHosted(page, { account: 'original' });
      const checked = target !== 'none' && target !== 'unusable';
      const token = invite(target === 'unusable' ? appOrigin + '/outside-the-mount' : checked ? foreign : undefined);
      const url = address('/invitation', { invite_token: token });
      await page.route('**' + joinPath, (route) => {
        server.state.account = session.account;
        return route.fulfill({ status: 200, json: { tenant_id: 'workspace' } });
      });
      if (target === 'refused' || target === 'retry then refused') {
        let unavailable = target === 'retry then refused';
        await page.route('**' + checkPath, (route) => {
          if (unavailable) {
            unavailable = false;
            return failure(route, 500, 'error.internal', 'Service unavailable.');
          }
          return failure(route, 400, 'error.app.redirect.url.not.registered', 'Not registered');
        });
      }

      await page.goto(url);
      const accept = page.getByTestId('invitation-accept');
      await expect(page.getByTestId('invitation-join')).toBeVisible();
      await expect(accept).toBeEnabled();
      await waitForRequestsSoFar(page);
      expect(server.requests(joinPath)).toHaveLength(0);
      expect(server.requests(checkPath)).toHaveLength(0);
      const visits = server.visits();
      const noFalseSuccess = session.name === 'over' ? await watchFor(page, '[data-testid="signed-in"]') : undefined;
      const joined = page.waitForResponse('**' + joinPath);
      await accept.click();
      expect((await joined).status()).toBe(200);
      const retry = page.getByRole('button', { name: 'Try again', exact: true });
      if (target === 'retry then refused') {
        await expect(page.getByTestId('sign-in-unavailable')).toBeVisible();
        await expect(retry).toBeEnabled();
        await expect(page.getByTestId('joined-signed-out')).toHaveCount(0);
        await expect(page.getByTestId('session-error')).toHaveCount(0);
        expect(server.requests(checkPath)).toHaveLength(1);
        expect(server.visits()).toEqual(visits);
        await retry.click();
      }

      if (target === 'accepted') {
        await expectDestination(page, joinedAddress('workspace'));
        expect(server.visits().filter((visit) => visit.startsWith('https://return.example.test/'))).toHaveLength(1);
      } else if (session.name === 'over') {
        await expect(page.getByTestId('joined-signed-out')).toBeVisible();
        await expect(page.getByRole('heading', { name: "You've joined the workspace", exact: true })).toBeVisible();
        await expect(page.getByText('Sign in again to continue.', { exact: true })).toBeVisible();
        await expect(page.getByText('If your password no longer works, choose Forgot Password.', { exact: true })).toBeVisible();
        const again = page.getByRole('button', { name: 'Sign in again', exact: true });
        await expect(again).toBeEnabled();
        await expect(page.getByTestId('sign-in-refused')).toHaveCount(0);
        await noFalseSuccess?.();
        await expect(page).toHaveURL(url);
        expect(server.visits()).toEqual(visits);
        await again.click();
        await expect(page).toHaveURL(
          (next) =>
            next.origin === appOrigin &&
            next.pathname === mount + '/signin' &&
            next.searchParams.get('prompt') === 'login' &&
            !next.searchParams.has('invite_token'),
        );
        await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
        await expect(page.getByLabel('Password', { exact: true })).toBeVisible();
      } else if (target === 'unusable') {
        await expectStopped(page);
      } else if (target !== 'none') {
        await expect(page.getByTestId('sign-in-refused')).toBeVisible();
        await expect(page.getByText(refusal, { exact: true })).toBeVisible();
        await expect(retry).toHaveCount(0);
      } else if (session.name === 'live') {
        await expectSignedIn(page);
      } else {
        await expect(page.getByRole('heading', { name: 'We could not check your session', exact: true })).toBeVisible();
        await expect(retry).toBeEnabled();
      }

      await waitForRequestsSoFar(page);
      if (target !== 'accepted' && session.name !== 'over') expect(server.visits()).toEqual(visits);
      if (target !== 'accepted' && !(session.name === 'live' && target === 'none')) {
        await expect(page.getByTestId('signed-in')).toHaveCount(0);
      }
      const joins = server.requests(joinPath);
      expect(joins.map((r) => r.method())).toEqual(['POST']);
      expect(joins[0]?.postDataJSON()).toMatchObject({ invite_token: token });
      if (target === 'none') {
        const afterJoin = server.traffic.slice(server.traffic.findIndex((r) => new URL(r.url()).pathname === joinPath) + 1);
        expect(afterJoin.some((r) => r.method() === 'POST' && new URL(r.url()).pathname === infoPath)).toBe(true);
      }
      const checks = server.requests(checkPath);
      expect(checks).toHaveLength(target === 'retry then refused' ? 2 : checked ? 1 : 0);
      for (const request of checks) expect(request.postDataJSON()).toMatchObject({ redirect_url: foreign });
    });
  }
}
