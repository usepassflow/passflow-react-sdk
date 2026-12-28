import { expect, test } from '../fixture';
import { chooseRecoveryMethod, screen, signInToFactor } from './enrollment-contract.helpers';
import { completedData, endpoint, finish, ok, paths, runtime, showCodes } from './enrollment-runtime.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { callback, expectAtRelyingParty, mockHostedParent, parent, underParent } from './two-factor-parent.helpers';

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

for (const [name, handoff, method] of [
  ['redirect_url', { redirect_url: `${callback}?code=rp-code&state=rp-state` }, 'GET'],
  ['form_post', { form_post: { action: callback, fields: { code: 'rp-code', state: 'rp-state' } } }, 'POST'],
] as const) {
  test(`a setup answered with ${name} opens the relying party only after the recovery codes`, async ({ page }) => {
    const http = await runtime(page, 'direct');
    const landings = await mockHostedParent(page);
    await endpoint(page, paths.confirm, [ok({ ...completedData, ...handoff })]);
    await signInToFactor(page, `?parent_challenge_id=${parent}`);
    await showCodes(page);
    await waitForRequestsSoFar(page);
    expect(landings).toEqual([]);

    await finish(page);
    await expectAtRelyingParty(page, landings);
    expect(landings[0]?.method).toBe(method);
    expect(http.posts.filter((post) => post.path === paths.confirm).map((post) => post.body)).toEqual([
      expect.objectContaining({ complete_login: true, parent_challenge_id: parent }),
    ]);
    expect(http.count(paths.verify)).toBe(0);
  });
}

test('a setup answered with an unsafe address shows an error after the recovery codes', async ({ page }) => {
  await runtime(page, 'direct');
  const landings = await mockHostedParent(page);
  await endpoint(page, paths.confirm, [ok({ ...completedData, redirect_url: 'javascript:alert(1)' })]);
  await signInToFactor(page, `?parent_challenge_id=${parent}`);
  await showCodes(page);
  await finish(page);
  await expect(screen(page, 'ended')).toContainText("We couldn't continue this authentication request.");
  expect(landings).toEqual([]);
});
