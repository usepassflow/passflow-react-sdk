import { expect, test } from '../fixture';
import { appOrigin, endpointFor, errorBody, jwt, password, setupEmailFlow, submitCredentials } from './email-verification.helpers';

test('an invitation for another email address is named on a password sign-up, and the typed values stay', async ({ page }) => {
  const serverText = 'The words of the server.';
  const invite = jwt({ type: 'invite', tenant_name: 'My Workspace', inviter_name: 'Alex Morgan' });
  const sent: Record<string, unknown>[] = [];
  await setupEmailFlow(page);
  await page.route('**/auth/register', (route) => {
    sent.push(route.request().postDataJSON());
    return route.fulfill({
      status: 400,
      json: errorBody('error.api.invite.email.mismatch', serverText, 400, '/auth/register'),
    });
  });
  await page.goto(`${appOrigin}/web/signup?invite_token=${invite}`);
  const email = page.getByLabel('Email', { exact: true });
  const secret = page.getByLabel('Password', { exact: true });
  await email.fill('other@example.com');
  await secret.fill(password);
  const submit = page.getByRole('button', { name: 'Sign Up', exact: true });
  await submit.click();

  await expect(page.getByRole('alert')).toHaveText(
    'This invitation is for another email address. Open your invitation link again and use that address.',
  );
  await expect(page.getByText(serverText)).toHaveCount(0);
  await expect(email).toHaveValue('other@example.com');
  await expect(secret).toHaveValue(password);
  await expect(submit).toBeEnabled();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({ invite_token: invite });
});

const parseError = 'error.api.token.parse.error';
const refusals = [
  ['signup', 400, "We couldn't create your account. Check the information you entered and try again."],
  ['signin', 401, "We couldn't sign you in. Check your details and try again."],
] as const;

for (const [flow, status, general] of refusals) {
  test(`a broken invitation link is named on a password ${flow}, and the same refusal without one is not`, async ({ page }) => {
    const sent: Record<string, unknown>[] = [];
    await setupEmailFlow(page);
    await page.route(`**${endpointFor(flow)}`, (route) => {
      sent.push(route.request().postDataJSON());
      return route.fulfill({ status, json: errorBody(parseError, 'The words of the server.', status, endpointFor(flow)) });
    });

    await submitCredentials(page, flow, '?invite_token=broken');
    await expect(page.getByRole('alert')).toHaveText('This invitation link is invalid or has expired.');
    await expect(page.getByText(general)).toHaveCount(0);

    await submitCredentials(page, flow);
    await expect(page.getByText(general)).toBeVisible();
    await expect(page.getByText('This invitation link is invalid or has expired.')).toHaveCount(0);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatchObject({ invite_token: 'broken' });
    expect(sent[1]).not.toHaveProperty('invite_token');
  });
}
