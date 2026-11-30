import { expect, test } from '../fixture';
import { chooseRecoveryMethod } from './enrollment-contract.helpers';
import { callback, expectAtRelyingParty, parent, underParent } from './two-factor-parent.helpers';

// A sign-in under an OIDC parent finishes its second factor with no tokens: the verify answer names where the browser
// goes next, a redirect or a form post to the relying party.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

test('a code answered with redirect_url goes to the relying party', async ({ page }) => {
  const { factorBodies, landings } = await underParent(page, '/auth/2fa/verify', {
    redirect_url: `${callback}?code=rp-code&state=rp-state`,
  });
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');

  await expectAtRelyingParty(page, landings);
  expect(factorBodies[0]).toMatchObject({ parent_challenge_id: parent });
  expect(landings[0]).toMatchObject({ method: 'GET', url: `${callback}?code=rp-code&state=rp-state` });
});

test('a code answered with form_post posts the fields to the relying party', async ({ page }) => {
  const { landings } = await underParent(page, '/auth/2fa/verify', {
    form_post: { action: callback, fields: { code: 'rp-code', state: 'rp-state' } },
  });
  await page.getByRole('textbox', { name: 'Verification code', exact: true }).pressSequentially('123456');

  await expectAtRelyingParty(page, landings);
  expect(landings[0]?.method).toBe('POST');
  expect(new URLSearchParams(landings[0]?.body ?? '')).toEqual(new URLSearchParams({ code: 'rp-code', state: 'rp-state' }));
});

test('a recovery code answered with redirect_url goes to the relying party', async ({ page }) => {
  const { factorBodies, landings } = await underParent(page, '/auth/2fa/recovery', {
    redirect_url: `${callback}?code=rp-code&state=rp-state`,
  });
  await chooseRecoveryMethod(page);
  await page.getByRole('textbox', { name: 'Recovery Code', exact: true }).fill('ABCD-EFGH-IJKL');
  await page.getByRole('button', { name: 'Verify', exact: true }).click();

  await expectAtRelyingParty(page, landings);
  expect(factorBodies[0]).toMatchObject({ parent_challenge_id: parent });
});
