import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { button, dialog, stepUpReply } from './bank-lock.helpers';
import { watchFor } from './hosted-page.helpers';
import { changes, expectForcedForm, guardAction, infoPath, pageApp, test } from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { endpoint, hostedPush, on, push, pushPage, turnOn, unanswerable, upgrade } from './push-enrolment.helpers';
import { challengePath } from './push-runtime.helpers';

const impossible =
  "This action needs a security level that isn't set up for this account. Add a passkey on this device, or contact customer support.";
const code = (page: Page) => dialog(page).getByTestId('upgrade-dialog-code');

async function verify(page: Page, digits: number) {
  const field = code(page);
  await expect(field).toHaveAttribute('maxlength', String(digits));
  await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
  await field.fill('12345678'.slice(0, digits - 1));
  await expect(button(dialog(page), 'Verify')).toBeDisabled();
  // The last digit submits the challenge.
  await field.fill('12345678'.slice(0, digits));
}

// The check after the permission question and the last one after each proof are separate.
for (const boundary of ['permission', 'first proof', 'retry proof'] as const) {
  for (const { name, answer } of changes) {
    test(`Turning approvals on stops after the ${boundary} when ${name}`, async ({ page }) => {
      const retry = boundary === 'retry proof';
      const card = await hostedPush(page, retry ? { firstPut: upgrade(['totp']) } : {});
      await expect(turnOn(page)).toBeEnabled();
      if (boundary === 'permission') card.state.permission = answer;
      else card.state.atProof.set(retry ? 1 : 0, answer);
      const stopped = await guardAction(page, card.api, answer);

      await turnOn(page).click();
      if (retry) await verify(page, 6);
      await stopped();
      expect(card.puts).toHaveLength(retry ? 1 : 0);
      expect(card.commits).toHaveLength(retry ? 1 : 0);
      expect(card.deletes).toEqual([]);
      if (boundary === 'permission') {
        expect(await endpoint(page)).toBeNull();
        expect(card.unsubscribed).toEqual([]);
      }
      if (boundary !== 'permission') expect(card.proofs).toHaveLength(retry ? 2 : 1);
      if (answer.status !== 401) {
        await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
        await expect(page.getByText(on, { exact: true })).toHaveCount(0);
      }
    });
  }
}

test('Turning approvals on asks for no session when the app holds the tokens', async ({ page }) => {
  const card = await pushPage(page, { hosted: false });
  await turnOn(page).click();
  await expect(page.getByRole('status')).toContainText(on);
  await waitForRequestsSoFar(page);
  expect(card.puts).toHaveLength(1);
  expect(card.events).not.toContain(infoPath);
});

for (const digits of [6, 8]) {
  test(`Turning approvals on after a ${digits}-digit code offers only the listed factors and registers once more`, async ({
    page,
  }) => {
    // The account has both TOTP and recovery codes, but only one challenge allows recovery.
    const factors = digits === 6 ? ['totp', 'recovery_codes'] : ['totp'];
    const card = await hostedPush(page, { firstPut: upgrade(factors, false, digits) });
    await turnOn(page).click();
    await expect(code(page)).toBeVisible();
    expect(card.puts).toHaveLength(1);
    const alternatives = dialog(page).getByTestId('upgrade-dialog-alternatives');
    if (digits === 6) {
      await alternatives.click();
      await expect(dialog(page).getByTestId(/^upgrade-dialog-factor-/)).toHaveCount(2);
      for (const factor of factors) await expect(dialog(page).getByTestId('upgrade-dialog-factor-' + factor)).toBeVisible();
    } else {
      await expect(alternatives).toHaveCount(0);
    }
    await verify(page, digits);
    await expect(page.getByRole('status')).toContainText(on);
    await expect(dialog(page)).toBeHidden();
    await waitForRequestsSoFar(page);
    expect(card.commits).toHaveLength(1);
    expect(card.commits[0]?.postData()).toContain('12345678'.slice(0, digits));
    expect(card.puts).toHaveLength(2);
    expect(card.proofs).toHaveLength(2);
    for (const [i, path] of card.events.entries()) {
      if (path === push) expect(card.events.slice(i - 2, i)).toEqual([challengePath, infoPath]);
    }
    expect(card.api.documents).toHaveLength(0);
  });
}

test('Turning approvals on when only a new sign-in helps opens the form once, with no prompt', async ({ page }) => {
  const card = await hostedPush(page, { firstPut: upgrade([], true) });
  const noDialog = await watchFor(page, '[data-testid="upgrade-dialog"]');
  await turnOn(page).click();
  await expectForcedForm(page, card.api.documents, card.url);
  await noDialog();
  expect(new URL(page.url()).searchParams.get('appid')).toBe(pageApp);
  expect(card.commits).toHaveLength(0);
  expect(card.puts).toHaveLength(1);
});

test('Turning approvals on when nothing can answer says why in the prompt and then on the card', async ({ page }) => {
  const card = await hostedPush(page, { firstPut: unanswerable });
  const noCode = await watchFor(page, '[data-testid="upgrade-dialog-code"]');
  await turnOn(page).click();
  await expect(dialog(page).getByText(impossible, { exact: true })).toBeVisible();
  await button(dialog(page), 'Close').click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByRole('heading', { name: 'Sign-in approvals' })).toBeVisible();
  await expect(page.getByTestId('push-enrolment').getByRole('alert')).toHaveText(impossible);
  await expect(page.getByRole('button')).toHaveCount(0);
  await noCode();
  await expect(page).toHaveURL(card.url);
  expect(card.api.documents).toHaveLength(0);
  expect(card.commits).toHaveLength(0);
  expect(card.puts).toHaveLength(1);
});

test('Turning approvals on still opens the code prompt for the older answer of the server', async ({ page }) => {
  const card = await hostedPush(page, { firstPut: stepUpReply(403, 'error.2fa.push.step_up_required') });
  await turnOn(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(code(page)).toBeEditable();
  await expect(button(dialog(page), 'Cancel')).toBeEnabled();
  expect(card.puts).toHaveLength(1);
  expect(card.commits).toHaveLength(0);
  expect(card.api.documents).toHaveLength(0);
});
