import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { errorBody, jwt } from './email-verification.helpers';
import {
  account, address, changes, expectForcedForm, guardAction, pageApp, signedIn, signedOut, submitPassword, test,
} from './hosted-page-account.helpers';
import { waitForRequestsSoFar } from './network.helpers';
import { type Answer, err, mockRoute } from './push-runtime.helpers';

const joinPath = '/user/tenant/join';
const joinButton = (page: Page) => page.getByTestId('invitation-accept');

// `after` is how the session answers once the server has the join.
async function invitation(page: Page, reply: Answer, after?: Answer) {
  const api = await account(page);
  const token = jwt({
    type: 'invite', aud: [pageApp], email: 'mailbox@example.com', invite_id: 'invite-a',
    inviter_id: 'owner', inviter_name: 'Workspace owner', tenant_name: 'Shared workspace', redirect_url: '',
  });
  const url = address('invitation', { invite_token: token });
  const joins = await mockRoute(page, joinPath, 'POST', () => {
    if (reply.status === 401) api.state.answer = signedOut;
    else if (after) api.state.answer = after;
    return reply;
  });
  await page.goto(url);
  await expect(page.getByRole('heading', { name: /Shared workspace/ })).toBeVisible();
  await expect(joinButton(page)).toBeEnabled();
  expect(joins).toHaveLength(0);
  return { api, joins, url, token };
}

// REQ-invite REQ-expired
test('An expired join returns to the same invitation after sign-in', async ({ page }) => {
  const { api, joins, url, token } = await invitation(page, signedOut);
  const logins = await mockRoute(page, '/auth/login', 'POST', () => {
    api.state.answer = signedIn();
    return { json: { hosted_session: true, sign_in_method: 'password' } };
  });
  await joinButton(page).click();
  await expectForcedForm(page, api.documents, url);
  expect(joins.map((r) => r.postDataJSON())).toEqual([expect.objectContaining({ invite_token: token })]);

  await submitPassword(page);
  await expect(page).toHaveURL(url);
  await expect(page.getByRole('heading', { name: /Shared workspace/ })).toBeVisible();
  await expect(joinButton(page)).toBeEnabled();
  await waitForRequestsSoFar(page);
  expect(logins).toHaveLength(1);
  expect(joins).toHaveLength(1);
});

// REQ-invite
for (const status of [400, 403]) {
  test(`Join ${status} keeps the invitation and shows the server message`, async ({ page }) => {
    const message = status === 400 ? 'Cette invitation a expiré.' : 'Cette adresse ne peut pas rejoindre ce groupe.';
    const { api, joins, url } = await invitation(page, {
      status, json: errorBody('error.invite.policy.custom', message, status, joinPath),
    });
    await joinButton(page).click();

    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(joinButton(page)).toBeEnabled();
    await waitForRequestsSoFar(page);
    await expect(page).toHaveURL(url);
    expect(joins).toHaveLength(1);
    expect(api.documents).toHaveLength(0);
  });
}

// REQ-person
for (const { name, answer } of changes) {
  test(`Join stops when ${name}`, async ({ page }) => {
    const { api, joins } = await invitation(page, { json: { tenant_id: 'shared' } });
    const expectStopped = await guardAction(page, api, answer);
    api.state.answer = answer;
    await joinButton(page).click();

    await expectStopped();
    expect(joins).toHaveLength(0);
  });
}

// REQ-person
test('Join names each new account and waits for another Accept before it joins', async ({ page }) => {
  const { api, joins, token } = await invitation(page, { json: { tenant_id: 'shared' } });
  for (const person of ['person-two', 'person-three']) {
    const email = person + '@example.test';
    api.state.answer = { json: { ...signedIn(person).json, account: email } };
    await joinButton(page).click();

    await expect.soft(page.getByText(`You're signed in as ${email}.`, { exact: true })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveText('Your sign-in changed. Check the account before you accept.');
    await expect(joinButton(page)).toBeEnabled();
    await waitForRequestsSoFar(page);
    expect(joins).toHaveLength(0);
  }

  await joinButton(page).click();
  await expect(page.getByRole('heading', { name: "You're signed in", exact: true })).toBeVisible();
  expect(joins.map((r) => r.postDataJSON())).toEqual([expect.objectContaining({ invite_token: token })]);
});

async function expectJoinedSignedOut(page: Page, { api, url }: Awaited<ReturnType<typeof invitation>>) {
  await expect(page.getByRole('heading', { name: "You've joined the workspace", exact: true })).toBeVisible();
  await expect(page.getByTestId('joined-signed-out')).toBeVisible();
  await expect(page.getByText('Sign in again to continue.', { exact: true })).toBeVisible();
  await expect(page.getByText('If your password no longer works, choose Forgot Password.', { exact: true })).toBeVisible();
  await expect(page.getByText("You're signed in")).toHaveCount(0);
  await expect(page.getByTestId('sign-in-refused')).toHaveCount(0);
  await waitForRequestsSoFar(page);
  await expect(page).toHaveURL(url);
  expect(api.documents).toHaveLength(0);
}

test('Join with the session unreadable asks to try again, and reads it again', async ({ page }) => {
  const opened = await invitation(page, { json: { tenant_id: 'shared' } }, err(500, 'error.server'));
  await joinButton(page).click();
  await expect(page.getByTestId('session-error')).toBeVisible();

  opened.api.state.answer = signedOut;
  await page.getByRole('button', { name: 'Try again', exact: true }).click();
  await expectJoinedSignedOut(page, opened);
});
