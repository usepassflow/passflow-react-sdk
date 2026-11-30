import { expect, test } from '../fixture';
import { factorPaths } from './enrollment-contract.helpers';
import { expectedAssertion } from './two-factor-passkey.helpers';
import { callback, expectAtRelyingParty, parent, underParent } from './two-factor-parent.helpers';

// A sign-in under an OIDC parent finishes its second factor with no tokens: the verify answer names where the browser
// goes next, a redirect or a form post to the relying party.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

for (const mode of ['redirect_url', 'form_post'] as const) {
  test(`a passkey answered with ${mode} reaches the relying party once`, async ({ page }) => {
    const fields = { code: 'rp-code', state: 'rp-state' };
    const redirect = `${callback}?${new URLSearchParams(fields)}`;
    const { factorBodies, landings } = await underParent(
      page,
      factorPaths.passkey,
      mode === 'redirect_url' ? { redirect_url: redirect } : { form_post: { action: callback, fields } },
    );
    await page.getByRole('button', { name: 'Use your passkey', exact: true }).click();

    await expectAtRelyingParty(page, landings);
    expect(factorBodies).toHaveLength(1);
    expect(factorBodies[0]).toMatchObject({
      challenge_id: 'first-factor-challenge',
      method: 'passkey',
      parent_challenge_id: parent,
      response: expect.any(String),
    });
    expect(JSON.parse(factorBodies[0]?.response as string)).toMatchObject(expectedAssertion);
    if (mode === 'redirect_url') {
      expect(landings[0]).toMatchObject({ method: 'GET', url: redirect });
    } else {
      expect(landings[0]).toMatchObject({ method: 'POST', url: callback });
      expect(Object.fromEntries(new URLSearchParams(landings[0]?.body ?? ''))).toEqual(fields);
    }
  });
}
