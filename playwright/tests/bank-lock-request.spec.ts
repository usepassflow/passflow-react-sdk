import type { Locator } from '@playwright/test';
import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const hash = 'f98d01e8f3826ca2a6ac491b3d967388a3bab5ed33daa857170efaf5d5d3c958';
const sign = 'Sign with security key';
const useKey = 'Use security key';
const vetoQuestion = 'Veto this change? It will never run.';
const withdrawQuestion = 'Withdraw this request? It will never run.';
const rejectQuestion = 'Reject this request? It will never run.';
const waitingRows = { Runs: 'Dec 6, 2026, 11:00 AM', 'Signed by': 'a@x.test, b@x.test', Vetoes: '0 of 1' };

type Story = {
  id: string;
  kind: string;
  text?: string;
  announcement?: 'status' | 'alert';
  buttons: readonly string[];
  rows?: Record<string, string | RegExp>;
  hash?: boolean;
  question?: string;
  busy?: string;
  disabled?: string;
  focus?: string;
  title?: string;
  link?: readonly [string, string];
  /** The heading's level: 1 is the title of the page around the card. */
  level?: number;
};

const stories: Story[] = [
  { id: 'loading', kind: 'loading', text: 'Loading…', announcement: 'status', buttons: [] },
  { id: 'load-failed', kind: 'failed', text: "We couldn't load this request.", announcement: 'alert', buttons: ['Try again'] },
  { id: 'not-found', kind: 'failed', text: 'Request not found.', announcement: 'alert', buttons: [] },
  { id: 'not-configured', kind: 'failed', text: 'Bank lock is not available on this server.', announcement: 'alert', buttons: [] },
  { id: 'created', kind: 'request', text: 'Waiting for signatures', buttons: [sign, 'Withdraw'], hash: true,
    rows: { 'Asked by': 'owner@x.test', Expires: 'Dec 7, 2026, 10:00 AM' } },
  { id: 'created-for-approver', kind: 'request', text: 'Waiting for signatures', buttons: [sign, 'Reject'], hash: true },
  { id: 'signing', kind: 'request', text: 'Waiting for the second signature', buttons: [sign], rows: { 'Signed by': 'a@x.test' } },
  { id: 'waiting', kind: 'request', text: 'Signed, waiting to run', buttons: [], rows: waitingRows },
  { id: 'waiting-can-veto', kind: 'request', text: 'Signed, waiting to run', buttons: ['Veto'], rows: waitingRows },
  { id: 'executing', kind: 'request', text: 'Running', buttons: [] },
  { id: 'executed', kind: 'request', text: 'Done', buttons: [], rows: { Result: 'The change was made.' } },
  { id: 'vetoed', kind: 'request', text: 'Vetoed', buttons: [], rows: { Vetoes: '1 of 1' } },
  { id: 'cancelled', kind: 'request', text: 'Cancelled', buttons: [], rows: { Result: /^Withdrawn/ } },
  { id: 'expired', kind: 'request', text: 'Expired', buttons: [] },
  { id: 'failed', kind: 'request', text: 'Failed', buttons: [], rows: { Result: 'Too few people could be told, so it did not run.' } },
  { id: 'no-rights', kind: 'request', text: 'Waiting for signatures', buttons: [], hash: true },
  { id: 'sign-starting', kind: 'request', buttons: [sign, 'Withdraw'], busy: sign, disabled: 'Withdraw' },
  { id: 'sign-hash', kind: 'sign', text: 'Check the hash, then use your security key.', buttons: [useKey, 'Back'], hash: true },
  { id: 'sign-touch-key', kind: 'sign', text: 'Touch your security key.', announcement: 'status', buttons: [useKey, 'Back'], hash: true, busy: useKey, disabled: 'Back' },
  { id: 'signed', kind: 'request', text: 'Signed.', announcement: 'status', buttons: [] },
  { id: 'veto-confirm', kind: 'confirm', question: vetoQuestion, buttons: ['Veto', 'Back'], focus: 'Veto' },
  { id: 'veto-busy', kind: 'confirm', question: vetoQuestion, buttons: ['Veto', 'Back'], busy: 'Veto', disabled: 'Back' },
  { id: 'veto-recorded', kind: 'request', text: 'Vetoed.', announcement: 'status', buttons: [] },
  { id: 'withdraw-confirm', kind: 'confirm', question: withdrawQuestion, buttons: ['Withdraw', 'Back'], focus: 'Withdraw' },
  { id: 'withdraw-busy', kind: 'confirm', question: withdrawQuestion, buttons: ['Withdraw', 'Back'], busy: 'Withdraw', disabled: 'Back' },
  { id: 'reject-confirm', kind: 'confirm', question: rejectQuestion, buttons: ['Reject', 'Back'], focus: 'Reject' },
  { id: 'action-error', kind: 'request', text: 'This request is closed.', announcement: 'alert', buttons: [sign, 'Withdraw'] },
  { id: 'origin-not-allowed', kind: 'origin', text: 'Approve on the Passflow page.', buttons: ['Back'],
    link: ['Open the Passflow page', 'https://auth.example.com/web/bank-lock?appid=D&tenant_id=T&request_id=R'] },
  { id: 'no-key', kind: 'request', text: 'Add a bank-lock key first.', announcement: 'alert', buttons: [sign], link: ['Add a bank-lock key', '#keys'] },
  { id: 'invitation', kind: 'request', title: 'Invite someone', buttons: [], rows: { Invitation: 'new@x.test as admin' } },
  { id: 'framed', kind: 'request', text: 'Waiting for signatures', buttons: [sign, 'Withdraw'], hash: true, level: 1 },
];

const button = (root: Locator, name: string) => root.getByRole('button', { name, exact: true });

for (const theme of themes) {
  for (const story of stories) {
    // REQ-1 through REQ-6, REQ-10 through REQ-12, REQ-19
    test(`BankLockRequest · ${story.id} · shows its ${story.kind} state and passes axe (${theme})`, async ({ page }) => {
      const title = story.title ?? (['loading', 'failed'].includes(story.kind) ? 'Locked change' : 'Delete the tenant');
      const root = await openPushStory(page, `components-banklockrequest--${story.id}`, theme, title);
      const region = root.getByRole('region', { name: title, exact: true });
      await expect(region).toHaveAttribute('data-testid', 'bank-lock-request');
      await expect(region).toHaveAttribute('data-state', story.kind);
      await expect(root.getByRole('heading')).toHaveCount(1);
      await expect(root.getByRole('heading', { name: title, level: story.level ?? 2 })).toBeVisible();
      if (story.text) {
        if (story.announcement) await expect(region.getByRole(story.announcement)).toHaveText(story.text);
        else await expect(region.getByText(story.text, { exact: true })).toBeVisible();
      }
      for (const [label, value] of Object.entries(story.rows ?? {})) {
        const term = region.locator('dt').and(region.getByText(label, { exact: true }));
        await expect(term).toBeVisible();
        // The adjacent definition belongs to this term in the description list.
        await expect(term.locator('xpath=following-sibling::*[1][self::dd]')).toHaveText(value);
      }
      const controls = story.question ? region.getByRole('group', { name: story.question, exact: true }) : region;
      await expect(region.getByRole('button')).toHaveCount(story.buttons.length);
      for (const name of story.buttons) await expect(button(controls, name)).toBeVisible();
      if (story.busy) await expect(button(controls, story.busy)).toHaveAttribute('aria-busy', 'true');
      if (story.disabled) await expect(button(controls, story.disabled)).toBeDisabled();
      if (story.focus) await expect(button(controls, story.focus)).toBeFocused();
      if (story.hash) {
        await expect(region.getByText('Hash', { exact: true })).toBeVisible();
        expect(await region.getByTestId('bank-lock-hash').textContent()).toBe(hash);
      }
      if (story.id === 'created') await expect(region.getByTestId('bank-lock-change')).toContainText('tenant.delete');
      if (story.id === 'sign-hash') await expect(region.getByText('Touch your security key.')).toHaveCount(0);
      await expect(region.getByRole('link')).toHaveCount(story.link ? 1 : 0);
      if (story.link) await expect(region.getByRole('link', { name: story.link[0] })).toHaveAttribute('href', story.link[1]);
    });
  }
}
