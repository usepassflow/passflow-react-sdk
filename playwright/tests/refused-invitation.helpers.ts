import type { Page } from '@playwright/test';
import { expect } from '../fixture';
import { expectSignedIn, jwt, tokens } from './email-verification.helpers';
import { corsHeaders, screen } from './enrollment-contract.helpers';
import { failure } from './enrollment-runtime.helpers';
import { fillCredentials } from './passwordless-approval.helpers';

export const invitation = jwt({ type: 'invite', invite_id: 'invite-1', tenant_name: 'My Workspace' });
export const invited = `?invite_token=${invitation}`;
/** The server refuses the invitation in the answer to a second factor. */
export const invitationRefusal = failure('error.api.invite.archived', 400);

/** The SDK's text and one button, to the sign-in form without the invitation. */
export async function leaveRefusedInvitation(page: Page) {
  const ended = screen(page, 'ended');
  await expect(ended).toContainText('This invitation link is invalid or has expired.');
  await expect(page.getByText('Private translated server diagnostic')).toHaveCount(0);
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(ended.getByRole('button')).toHaveText(['Sign in']);
  await ended.getByRole('button').click();
  await expect(page).toHaveURL((url) => url.pathname.endsWith('/signin') && !url.searchParams.has('invite_token'));
}

/** Leaves the ended screen, then signs in with a password on a page that takes tokens. */
export async function signInWithoutInvitation(page: Page) {
  await leaveRefusedInvitation(page);
  const answer = tokens();
  await page.route('**/auth/login', (route) => route.fulfill({ headers: corsHeaders, json: answer }));
  const login = page.waitForRequest((request) => request.url().endsWith('/auth/login') && request.method() === 'POST');
  await fillCredentials(page);
  await page.getByRole('button', { name: 'Sign In', exact: true }).click();
  expect((await login).postDataJSON()).not.toHaveProperty('invite_token');
  await expectSignedIn(page, answer);
}
