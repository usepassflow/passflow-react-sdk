import type { Page } from '@playwright/test';
import { deferred } from '../../src/test/bank-lock-fixtures';
import {
  grace,
  invitationFixture,
  me,
  owner,
  refusedId,
  rootGroupId,
  sam,
  tenantFixture,
  tenantId,
  userFixture,
} from '../../src/test/tenant-members-fixtures';
import { expect, test } from '../fixture';
import { appOrigin } from './email-verification.helpers';
import { type Answer, err } from './push-runtime.helpers';
import { expectFramed } from './screen-frame.helpers';
import { membersUrl, region, serverLink, tenantServer } from './tenant-members.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const membersList = (page: Page) => region(page).getByRole('list', { name: 'Members' });
const openList = (page: Page) => region(page).getByRole('list', { name: 'Open invitations' });
const row = (page: Page, id: string) => region(page).getByTestId(`tenant-members-row-${id}`);
/** The link's copy result has a status of its own, beside that of the last action. */
const status = (page: Page, text: string) => region(page).getByRole('status').filter({ hasText: text });
const press = (page: Page, name: RegExp | string) => region(page).getByRole('button', { name }).click();

/** The server's refusal, with the text it sends. */
const refusedWith = (status: number, id: string, message: string): Answer => ({
  status,
  json: { error: { status, id, message, location: '', time: '' } },
});

test('the page shows loading, then the members with their roles and the open invitations', async ({ page }) => {
  const answered = deferred<Answer>();
  await tenantServer(page, { answers: { [`GET /user/tenant/${tenantId}`]: () => answered.promise } });
  await page.goto(membersUrl);
  await expect(region(page).getByRole('status')).toHaveText('Loading…');
  answered.resolve({ json: tenantFixture() });

  await expect(membersList(page).getByRole('listitem')).toHaveCount(4);
  await expect(row(page, me)).toContainText('Olga Owner');
  await expect(row(page, me).getByRole('button')).toHaveCount(0);
  await expect(row(page, 'grace')).toContainText('grace@example.test · admin');
  await expect(row(page, 'guest')).toContainText('In other groups only');
  await expect(openList(page).getByRole('listitem')).toContainText('user · Expires Dec 31, 2026');
  await expectFramed(page, region(page), 'Members');
});

test('an empty list of invitations and a null one read the same', async ({ page }) => {
  await tenantServer(page, { answers: { [`GET /user/tenant/${tenantId}/invitations`]: { json: { invites: null } } } });
  await page.goto(membersUrl);
  await expect(region(page).getByRole('heading', { name: 'No open invitations' })).toBeVisible();
});

test('an emailed invitation joins the list and empties the field', async ({ page }) => {
  const server = await tenantServer(page);
  await page.goto(membersUrl);
  const email = region(page).getByRole('textbox', { name: 'Email (optional)' });
  await email.fill('ada@example.test');
  await region(page).getByRole('combobox', { name: 'Role' }).selectOption('admin');
  await press(page, 'Invite');

  await expect(region(page).getByRole('status')).toHaveText('Invitation sent to ada@example.test.');
  await expect(openList(page).getByRole('listitem')).toHaveCount(2);
  await expect(email).toHaveValue('');
  // The next invitation must not carry on with this one's role.
  await expect(region(page).getByRole('combobox', { name: 'Role' })).toHaveValue('user');
  expect(server.writes).toEqual([
    { route: 'POST /user/invite', body: { tenant: tenantId, email: 'ada@example.test', role: 'admin', send_to_email: true } },
  ]);
});

test('a refused invitation keeps the typed address', async ({ page }) => {
  const text = 'This person already has this role.';
  await tenantServer(page, {
    answers: { 'POST /user/invite': refusedWith(400, 'error.api.invite.user.already.has.role', text) },
  });
  await page.goto(membersUrl);
  const email = region(page).getByRole('textbox', { name: 'Email (optional)' });
  await email.fill('ada@example.test');
  await press(page, 'Invite');
  await expect(region(page).getByRole('alert')).toHaveText(text);
  await expect(email).toHaveValue('ada@example.test');
});

test.describe('with the clipboard', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('an invitation without an email gives a link to copy', async ({ page }) => {
    const server = await tenantServer(page);
    await page.goto(membersUrl);
    await press(page, 'Invite');

    await expect(region(page).getByText('Copy this link and send it to the person.')).toBeVisible();
    const copy = region(page).getByRole('button', { name: 'Copy link' });
    await expect(copy).toBeFocused();
    await copy.click();
    await expect(status(page, 'Copied.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(serverLink('token-2'));
    expect(server.writes).toEqual([
      { route: 'POST /user/invite', body: { tenant: tenantId, role: 'user', send_to_email: false } },
    ]);
  });

  test('the same link asked for again does not claim to be copied', async ({ page }) => {
    await tenantServer(page);
    await page.goto(membersUrl);
    await press(page, /^Get link new@example.test/);
    await press(page, 'Copy link');
    await expect(status(page, 'Copied.')).toBeVisible();
    await press(page, /^Get link new@example.test/);
    await expect(region(page).getByRole('button', { name: 'Copy link' })).toBeEnabled();
    await expect(status(page, 'Copied.')).toHaveCount(0);
  });
});

test('the link opens the address in invitationUrl, for a new and for an open invitation', async ({ page }) => {
  await tenantServer(page);
  const own = `${appOrigin}/invitation`;
  await page.goto(`${membersUrl}&invitation_url=${encodeURIComponent(own)}`);
  const link = region(page).getByTestId('tenant-members-link');
  await press(page, 'Invite');
  await expect(link).toHaveText(`${own}?invite_token=token-2`);
  await press(page, /^Get link new@example.test/);
  await expect(link).toHaveText(`${own}?invite_token=token-of-invite-1`);
});

test('a refused clipboard leaves the link to select', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('refused')) } });
  });
  await tenantServer(page);
  await page.goto(membersUrl);
  await press(page, 'Invite');
  await press(page, 'Copy link');
  await expect(status(page, "We couldn't copy the link. Select it and copy it.")).toBeVisible();
  await expect(region(page).getByTestId('tenant-members-link')).toHaveText(serverLink('token-2'));
});

test('a role changes after the choice, which says that the member is signed out', async ({ page }) => {
  const server = await tenantServer(page);
  await page.goto(membersUrl);
  await press(page, /^Change role sam@example.test/);
  const form = region(page).getByRole('form', { name: 'Change the role of sam@example.test' });
  await expect(form).toContainText('The new role replaces: user, editor. They will have to sign in again.');
  // Two roles: neither is preselected, and nothing is sent before a choice.
  await expect(form.getByRole('button', { name: 'Change role' })).toBeDisabled();
  await form.getByRole('combobox', { name: 'Role' }).selectOption('admin');
  await form.getByRole('button', { name: 'Change role' }).click();

  await expect(region(page).getByRole('status')).toHaveText('Role changed. They will have to sign in again.');
  await expect(row(page, 'sam')).toContainText('admin');
  await expect(row(page, 'sam')).not.toContainText('editor');
  expect(server.writes).toEqual([
    { route: `POST /user/tenant/${tenantId}/group/${rootGroupId}/change`, body: { user_id: 'sam', roles: ['admin'] } },
  ]);
});

test('the role a member already has cannot be given again', async ({ page }) => {
  await tenantServer(page);
  await page.goto(membersUrl);
  await press(page, /^Change role Grace Hopper/);
  const role = region(page).getByRole('combobox', { name: 'Role' });
  const change = region(page).getByRole('button', { name: 'Change role' });
  await expect(role).toHaveValue('admin');
  await expect(change).toBeDisabled();
  await role.selectOption('user');
  await expect(change).toBeEnabled();
  await role.selectOption('admin');
  await expect(change).toBeDisabled();
});

test('a member is removed only after the confirmation', async ({ page }) => {
  const server = await tenantServer(page);
  await page.goto(membersUrl);
  const question = region(page).getByRole('group', {
    name: 'Remove Grace Hopper from Acme? They lose access at once. You can invite them again.',
  });
  await press(page, /^Remove Grace Hopper/);
  await question.getByRole('button', { name: 'Back' }).click();
  await expect(row(page, 'grace')).toBeVisible();
  expect(server.writes).toEqual([]);

  await press(page, /^Remove Grace Hopper/);
  await question.getByRole('button', { name: 'Remove' }).click();
  await expect(region(page).getByRole('status')).toHaveText('Member removed.');
  await expect(row(page, 'grace')).toHaveCount(0);
  expect(server.writes.map(({ route }) => route)).toEqual([`DELETE /user/tenant/${tenantId}/user/grace`]);
});

test('an open invitation is sent again, and cancelled after the confirmation', async ({ page }) => {
  const server = await tenantServer(page);
  await page.goto(membersUrl);
  await press(page, /^Resend new@example.test/);
  await expect(region(page).getByRole('status')).toHaveText(
    'Invitation sent to new@example.test. The old link no longer works.',
  );

  await press(page, /^Cancel new@example.test/);
  const question = region(page).getByRole('group', {
    name: 'Cancel the invitation for new@example.test? Its link stops working.',
  });
  await question.getByRole('button', { name: 'Cancel invitation' }).click();
  await expect(region(page).getByRole('status')).toHaveText('Invitation cancelled.');
  await expect(region(page).getByRole('heading', { name: 'No open invitations' })).toBeVisible();
  expect(server.writes.map(({ route }) => route)).toEqual([
    'POST /user/invite/invite-1/resend',
    'DELETE /user/invite/invite-1',
  ]);
});

test('focus stays in the card when the invitation of a pressed button is gone', async ({ page }) => {
  let gone = false;
  await tenantServer(page, {
    answers: {
      'POST /user/invite/invite-1/resend': async () => {
        gone = true;
        return refusedWith(404, 'error.invitation.not_found', 'Invitation not found.');
      },
      [`GET /user/tenant/${tenantId}/invitations`]: async () => ({ json: { invites: gone ? [] : [invitationFixture()] } }),
    },
  });
  await page.goto(membersUrl);
  await region(page)
    .getByRole('button', { name: /^Resend new@example.test/ })
    .press('Enter');
  await expect(region(page).getByRole('alert')).toHaveText('Invitation not found.');
  await expect(row(page, 'invite-1')).toHaveCount(0);
  await expect(region(page)).toBeFocused();
});

test('while an action runs, every other control is locked', async ({ page }) => {
  const answered = deferred<Answer>();
  await tenantServer(page, { answers: { 'POST /user/invite/invite-1/resend': () => answered.promise } });
  await page.goto(membersUrl);
  await press(page, /^Resend new@example.test/);
  await expect(region(page).getByRole('button', { name: /^Resend/ })).toHaveAttribute('aria-busy', 'true');
  await expect(region(page).getByRole('button', { name: 'Invite' })).toBeDisabled();
  await expect(region(page).getByRole('button', { name: /^Remove Grace Hopper/ })).toBeDisabled();
  answered.resolve({ json: { result: 'ok' } });
  await expect(region(page).getByRole('button', { name: 'Invite' })).toBeEnabled();
});

test("a refused change shows the server's text and keeps the list", async ({ page }) => {
  const text = 'The tenant must keep at least one owner.';
  await tenantServer(page, {
    answers: { [`DELETE /user/tenant/${tenantId}/user/grace`]: refusedWith(400, 'error.tenant.last_owner', text) },
  });
  await page.goto(membersUrl);
  await press(page, /^Remove Grace Hopper/);
  await region(page).getByRole('group').getByRole('button', { name: 'Remove' }).click();
  await expect(region(page).getByRole('alert')).toHaveText(text);
  await expect(row(page, 'grace')).toBeVisible();
});

test('a change the bank lock holds says that it waits', async ({ page }) => {
  await tenantServer(page, {
    answers: {
      [`DELETE /user/tenant/${tenantId}/user/grace`]: { status: 202, json: { bank_lock_request: { id: 'request-1' } } },
    },
  });
  await page.goto(membersUrl);
  await press(page, /^Remove Grace Hopper/);
  await region(page).getByRole('group').getByRole('button', { name: 'Remove' }).click();
  await expect(region(page).getByRole('status')).toHaveText('This change waits for approval.');
  await expect(row(page, 'grace')).toBeVisible();
});

test('a plain member sees one line and no controls', async ({ page }) => {
  await tenantServer(page, { answers: { [`GET /user/tenant/${tenantId}`]: err(403, refusedId) } });
  await page.goto(membersUrl);
  await expect(region(page).getByRole('alert')).toHaveText("You can't manage the members here.");
  await expect(region(page).getByRole('button')).toHaveCount(0);
});

test('a failed read offers another try', async ({ page }) => {
  let fails = true;
  await tenantServer(page, {
    answers: {
      [`GET /user/tenant/${tenantId}`]: async () =>
        fails ? refusedWith(500, 'error.storage', 'The storage is down.') : { json: tenantFixture() },
    },
  });
  await page.goto(membersUrl);
  await expect(region(page).getByRole('alert')).toHaveText("We couldn't load the members.");
  fails = false;
  await press(page, 'Try again');
  await expect(membersList(page).getByRole('listitem')).toHaveCount(4);
  // The pressed button is gone, and the keyboard goes on from here.
  await expect(region(page)).toBeFocused();
});

test('an invitation that was saved although its email failed is in the list', async ({ page }) => {
  let saved = false;
  await tenantServer(page, {
    answers: {
      'POST /user/invite': async () => {
        saved = true;
        return refusedWith(500, 'error.email', 'dial tcp mail.internal:25: refused');
      },
      [`GET /user/tenant/${tenantId}/invitations`]: async () => ({
        json: { invites: saved ? [invitationFixture({ email: 'ada@example.test' })] : [] },
      }),
    },
  });
  await page.goto(membersUrl);
  await region(page).getByRole('textbox', { name: 'Email (optional)' }).fill('ada@example.test');
  await press(page, 'Invite');
  await expect(region(page).getByRole('alert')).toHaveText('Something went wrong. Try again.');
  await expect(openList(page)).toContainText('ada@example.test');
});

test('the list of invitations says that older ones are not in it', async ({ page }) => {
  await tenantServer(page);
  await page.goto(membersUrl);
  await expect(
    region(page).getByText(
      'Only the newest invitation for each email and the newest link are shown. Older ones work until they expire.',
    ),
  ).toBeVisible();
});

test('without the roles user and guest nobody is invited before a role is picked', async ({ page }) => {
  const roles = ['owner', 'admin', 'editor'].map((name) => ({ id: `role-${name}`, tenant_id: tenantId, name }));
  const server = await tenantServer(page, { tenants: [tenantFixture({ roles })] });
  await page.goto(membersUrl);
  const role = region(page).getByRole('combobox', { name: 'Role' });
  const invite = region(page).getByRole('button', { name: 'Invite' });
  await expect(role).toHaveValue('');
  await expect(invite).toBeDisabled();
  await region(page).getByRole('textbox', { name: 'Email (optional)' }).press('Enter');
  expect(server.writes).toEqual([]);
  await role.selectOption('editor');
  await invite.click();
  await expect(region(page).getByRole('button', { name: 'Copy link' })).toBeVisible();
  // The next one waits for a role again.
  await expect(role).toHaveValue('');
  expect(server.writes.map(({ body }) => body)).toEqual([{ tenant: tenantId, role: 'editor', send_to_email: false }]);
});

test('a question about a member keeps the invitation typed so far', async ({ page }) => {
  await tenantServer(page);
  await page.goto(membersUrl);
  await region(page).getByRole('textbox', { name: 'Email (optional)' }).fill('ada@example.test');
  await region(page).getByRole('combobox', { name: 'Role' }).selectOption('admin');
  await press(page, /^Remove Grace Hopper/);
  await press(page, 'Back');
  await expect(region(page).getByRole('textbox', { name: 'Email (optional)' })).toHaveValue('ada@example.test');
  await expect(region(page).getByRole('combobox', { name: 'Role' })).toHaveValue('admin');
});

// Some screen readers stay silent about a status that arrives with its text.
test('the result of a confirmed action is written into a status that was there before', async ({ page }) => {
  await tenantServer(page);
  await page.goto(membersUrl);
  await press(page, /^Remove Grace Hopper/);
  await region(page)
    .getByRole('status')
    .evaluate((element) => element.setAttribute('data-was-there', ''));
  await region(page).getByRole('group').getByRole('button', { name: 'Remove' }).click();
  await expect(region(page).locator('[data-was-there]')).toHaveText('Member removed.');
});

test('an admin who is no owner gets no control on an owner and cannot give that role', async ({ page }) => {
  const users = [userFixture(me, ['admin']), { ...owner, id: 'boss' }, grace, sam];
  await tenantServer(page, { tenants: [tenantFixture({ users_in_groups: { [rootGroupId]: users } })] });
  await page.goto(membersUrl);
  await expect(row(page, 'boss')).toBeVisible();
  await expect(row(page, 'boss').getByRole('button')).toHaveCount(0);
  await expect(row(page, 'grace').getByRole('button')).toHaveCount(2);
  await expect(region(page).getByRole('combobox', { name: 'Role' }).getByRole('option')).toHaveText(['admin', 'user']);
});

test('a user of one tenant needs no tenant id', async ({ page }) => {
  await tenantServer(page);
  await page.goto(`${appOrigin}/tenant-members`);
  await expect(row(page, 'grace')).toBeVisible();
  await page.goto(`${appOrigin}/tenant-members/in-page`);
  await expect(row(page, 'grace')).toBeVisible();
});

test('without a tenant id, a user of two tenants sees one line on the page and nothing in it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  await tenantServer(page, { tenants: [tenantFixture(), tenantFixture({ tenant_id: 'tenant-2' })] });
  await page.goto(`${appOrigin}/tenant-members`);
  await expect(region(page).getByRole('alert')).toHaveText("You can't manage the members here.");
  expect(errors.join()).toContain('tenantId');
  await page.goto(`${appOrigin}/tenant-members/in-page`);
  await expect(page.getByRole('heading', { name: 'Team' })).toBeVisible();
  await expect(page.getByRole('main')).toHaveText('Team');
});

test('a plain member sees nothing of the list inside a page, not even while it is read', async ({ page }) => {
  const answered = deferred<Answer>();
  const refused = page.waitForResponse((response) => response.status() === 403);
  await tenantServer(page, { answers: { [`GET /user/tenant/${tenantId}`]: () => answered.promise } });
  const asked = page.waitForRequest((request) => request.url().endsWith(`/user/tenant/${tenantId}`));
  await page.goto(`${appOrigin}/tenant-members/in-page?tenant_id=${tenantId}`);
  await asked;
  await expect(page.getByRole('main')).toHaveText('Team');
  answered.resolve(err(403, refusedId));
  await refused;
  // A card would come with the next render: give it the time to.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.getByRole('main')).toHaveText('Team');
});

test('two tenants on one page do not touch each other', async ({ page }) => {
  const other = tenantFixture({
    tenant_id: 'tenant-2',
    tenant_name: 'Beta',
    users_in_groups: { [rootGroupId]: [owner, grace] },
  });
  const server = await tenantServer(page, {
    tenants: [tenantFixture(), other],
    invitations: [invitationFixture(), invitationFixture({ id: 'invite-b', tenant: 'tenant-2', email: 'beta@example.test' })],
  });
  await page.goto(`${appOrigin}/tenant-members/in-page?tenant_id=${tenantId}&tenant_id=tenant-2`);
  const first = region(page, 'Members of tenant-1');
  const second = region(page, 'Members of tenant-2');
  await expect(second).toContainText('beta@example.test');
  await expect(first).not.toContainText('beta@example.test');
  await expect(page.getByRole('main')).toHaveCount(1);

  await second.getByRole('button', { name: /^Remove Grace Hopper/ }).click();
  await second.getByRole('group').getByRole('button', { name: 'Remove' }).click();
  await expect(second.getByTestId('tenant-members-row-grace')).toHaveCount(0);
  await expect(first.getByTestId('tenant-members-row-grace')).toBeVisible();
  expect(server.writes.map(({ route }) => route)).toEqual(['DELETE /user/tenant/tenant-2/user/grace']);
  const ids = await page.evaluate(() => [...document.querySelectorAll('main [id]')].map(({ id }) => id));
  expect(new Set(ids).size).toBe(ids.length);
});

test('everything works with the keyboard alone', async ({ page }) => {
  const server = await tenantServer(page);
  await page.goto(membersUrl);
  const { keyboard } = page;
  await expect(row(page, 'grace')).toBeVisible();
  await keyboard.press('Tab');
  await expect(region(page).getByRole('textbox', { name: 'Email (optional)' })).toBeFocused();
  await keyboard.press('Tab');
  await expect(region(page).getByRole('combobox', { name: 'Role' })).toBeFocused();
  await keyboard.press('a');
  await expect(region(page).getByRole('combobox', { name: 'Role' })).toHaveValue('admin');
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(region(page).getByRole('button', { name: 'Copy link' })).toBeFocused();

  // On to the first member with controls: remove, back out, and go on from the top of the lists.
  await keyboard.press('Tab');
  await expect(region(page).getByRole('button', { name: /^Change role Grace Hopper/ })).toBeFocused();
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(region(page).getByRole('group').getByRole('button', { name: 'Remove' })).toBeFocused();
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(region(page)).toBeFocused();
  await keyboard.press('Tab');
  await expect(region(page).getByRole('textbox', { name: 'Email (optional)' })).toBeFocused();
  for (let i = 0; i < 3; i++) await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(region(page).getByRole('combobox', { name: 'Role' })).toBeFocused();
  await keyboard.press('u');
  await keyboard.press('Tab');
  await keyboard.press('Enter');
  await expect(region(page).getByRole('status')).toHaveText('Role changed. They will have to sign in again.');
  expect(server.writes.map(({ route }) => route)).toEqual([
    'POST /user/invite',
    `POST /user/tenant/${tenantId}/group/${rootGroupId}/change`,
  ]);
});
