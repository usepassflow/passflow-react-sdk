import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { factorPaths, failState, onFactorPost, onState, screen } from './enrollment-contract.helpers';
import {
  address, app, checkPath, expectDestination, expectFactor, expectNoDeparture, expectPrompt, expectRefusedAddress,
  expectSignedIn, factor, failure, foreign, type HostedServer, joined, mockHosted, submit, verifyFactor,
} from './hosted-page.helpers';
import { OTP } from './passwordless-approval.helpers';

const complete = '/auth/passwordless/complete';
const invitation = { redirect_url: foreign, tenant_id: 'team' };

/** Opens the emailed link of a login that accepts an invitation. The page's address names no invitation. */
async function openLink(page: Page, answer: Record<string, unknown>, server: HostedServer) {
  const owed = 'tfa_token' in answer;
  await page.route('**' + complete, (route) => (owed ? route.fulfill({ json: answer }) : server.complete(route, answer)));
  const sent = page.waitForRequest('**' + complete);
  await page.goto(address('/verify-challenge-otp', { app_id: app, challenge_id: 'invited-link', otp: OTP }));
  expect((await sent).postDataJSON()).toMatchObject({ challenge_id: 'invited-link', otp: OTP });
}

const departures = (server: HostedServer) => server.visits().filter((url) => url.startsWith('https://return.example.test/'));

test('an emailed link that accepted an invitation opens its address', async ({ page }) => {
  const server = await mockHosted(page);
  await openLink(page, { invitation }, server);
  await expectDestination(page, joined('team'));
  expect(server.requests(checkPath).map((request) => request.postDataJSON())).toEqual([
    expect.objectContaining({ redirect_url: foreign }),
  ]);
});

test('an address the app no longer allows is not opened after an emailed link', async ({ page }) => {
  const server = await mockHosted(page);
  await page.route('**' + checkPath, (route) =>
    failure(route, 400, 'error.app.redirect.url.not.registered', 'Not registered'),
  );
  await openLink(page, { invitation }, server);
  await expectRefusedAddress(page, true);
  expect(departures(server)).toEqual([]);
});

for (const [name, answer] of Object.entries({
  'an invitation without an address': { invitation: { tenant_id: 'team' } },
  'an answer that names no invitation': {},
})) {
  test(`an emailed link with ${name} ends on the signed-in page`, async ({ page }) => {
    const server = await mockHosted(page);
    await openLink(page, answer, server);
    await expectSignedIn(page);
    await expectNoDeparture(page, server);
  });
}

test('an emailed link that owes a second factor opens the address only after it', async ({ page }) => {
  const server = await mockHosted(page);
  await openLink(page, { ...factor, invitation }, server);
  await expectFactor(page);
  await expectNoDeparture(page, server);
  await verifyFactor(page);
  await expectDestination(page, joined('team'));
});

test('a refused second factor after an emailed link opens nothing', async ({ page }) => {
  const server = await mockHosted(page);
  await onFactorPost(page, factorPaths.totp, (route) => failure(route, 400, 'error.api.2fa.code_invalid', 'Invalid code'));
  await openLink(page, { ...factor, invitation }, server);
  const refused = page.waitForResponse('**' + factorPaths.totp);
  await verifyFactor(page);
  expect((await refused).status()).toBe(400);
  await expect(screen(page, 'verify')).toBeVisible();
  await expectNoDeparture(page, server);
});

test('the next login after an abandoned second factor does not open the address', async ({ page }) => {
  const server = await mockHosted(page);
  await onState(page, (route) => failState(route, 'error.not.implemented', 501));
  await openLink(page, { ...factor, invitation }, server);
  await expect(screen(page, 'unavailable')).toBeVisible();
  await page.getByRole('button', { name: /back to sign in/i }).click();
  await expectPrompt(page);
  await submit(page);
  await expectSignedIn(page);
  await expectNoDeparture(page, server);
});
