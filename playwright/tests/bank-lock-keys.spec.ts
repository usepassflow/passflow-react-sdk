import type { Locator } from '@playwright/test';
import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';
import { boundsOf } from './screen-frame.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

const title = 'Bank-lock keys';
const question = 'Remove Desk key? It can no longer sign.';
const desk = ['k1', 'Desk key', 'Last used Dec 3, 2026, 10:00 AM'] as const;
const spare = ['k2', 'Spare key', 'Added Nov 28, 2026, 8:00 AM'] as const;
const old = ['k3', 'Old key', "Can't sign on this server"] as const;

type Story = {
  id: string;
  kind: string;
  status?: string;
  alert?: string;
  keys?: ReadonlyArray<readonly [string, string, string]>;
  /** What the name field holds, in the step that asks for it. */
  typedName?: string;
  link?: readonly [string, string];
  /** The heading's level: 1 is the title of the page around the card. */
  level?: number;
};

const stories: Story[] = [
  { id: 'loading', kind: 'loading', status: 'Loading…' },
  { id: 'load-failed', kind: 'failed', alert: "We couldn't load your keys." },
  { id: 'not-configured', kind: 'failed', alert: 'Bank lock is not available on this server.' },
  { id: 'empty', kind: 'keys', status: 'No bank-lock keys yet.', keys: [] },
  { id: 'list', kind: 'keys', keys: [desk, spare] },
  { id: 'unusable-key', kind: 'keys', keys: [desk, old] },
  { id: 'adding', kind: 'loading', status: 'Touch your security key.' },
  { id: 'name', kind: 'name', typedName: '' },
  { id: 'name-error', kind: 'name', alert: 'This key model is not accepted.', typedName: 'Travel key' },
  { id: 'added', kind: 'added', status: 'Travel key was added.' },
  { id: 'added-long-name', kind: 'added', status: `${'k'.repeat(90)} was added.` },
  { id: 'added-back-to-request', kind: 'added', status: 'Travel key was added.', link: ['Back to the request', '#request'] },
  { id: 'remove-confirm', kind: 'confirm' },
  { id: 'remove-error', kind: 'confirm', alert: 'Something went wrong. Try again.' },
  { id: 'removing', kind: 'confirm' },
  { id: 'origin-not-allowed', kind: 'origin' },
  { id: 'back-to-request', kind: 'keys', keys: [desk, spare], link: ['Back to the request', '#request'] },
  { id: 'load-failed-back-to-request', kind: 'failed', alert: "We couldn't load your keys.", link: ['Back to the request', '#request'] },
  { id: 'framed', kind: 'keys', keys: [desk, spare], level: 1 },
];

const button = (root: Locator, name: string) => root.getByRole('button', { name, exact: true });

for (const theme of themes) {
  for (const story of stories) {
    // REQ-8, REQ-9, REQ-10, REQ-11, REQ-12, REQ-19
    test(`BankLockKeys · ${story.id} · shows its ${story.kind} state and passes axe (${theme})`, async ({ page }) => {
      const root = await openPushStory(page, `components-banklockkeys--${story.id}`, theme, title);
      const region = root.getByRole('region', { name: title, exact: true });
      await expect(region).toHaveAttribute('data-testid', 'bank-lock-keys');
      await expect(region).toHaveAttribute('data-state', story.kind);
      await expect(root.getByRole('heading')).toHaveCount(1);
      await expect(root.getByRole('heading', { name: title, level: story.level ?? 2 })).toBeVisible();
      await expect(region.getByRole('link')).toHaveCount(story.link ? 1 : 0);
      if (story.link) await expect(region.getByRole('link', { name: story.link[0] })).toHaveAttribute('href', story.link[1]);
      if (story.status) await expect(region.getByRole('status')).toHaveText(story.status);
      await expect(region.getByRole('alert')).toHaveCount(story.alert ? 1 : 0);
      if (story.alert) await expect(region.getByRole('alert')).toHaveText(story.alert);
      expect(await region.evaluate((card) => card.scrollWidth <= card.clientWidth)).toBe(true);
      // Each screen has its own things only.
      await expect(region.getByRole('textbox')).toHaveCount(story.kind === 'name' ? 1 : 0);
      await expect(region.getByRole('list')).toHaveCount(story.keys?.length ? 1 : 0);
      if (story.keys) {
        const list = region.getByRole('list', { name: title });
        if (story.keys.length) {
          await expect(list.getByRole('listitem')).toHaveCount(story.keys.length);
          for (const [id, name, detail] of story.keys) {
            const row = list.getByTestId(`bank-lock-key-${id}`);
            await expect(row).toHaveRole('listitem');
            const nameOutsideButton = row.getByText(name, { exact: true }).and(row.locator(':not(button, button *)'));
            await expect(nameOutsideButton).toBeVisible();
            await expect(row.getByText(detail, { exact: true })).toBeVisible();
            await expect(button(row, `Remove ${name}`)).toBeEnabled();
          }
        }
        await expect(button(region, 'Add a key')).toBeEnabled();
      } else if (story.kind === 'name') {
        const name = region.getByRole('textbox', { name: 'Key name (optional)', exact: true });
        await expect(name).toBeFocused();
        await expect(name).toHaveValue(story.typedName ?? '');
        await expect(button(region, 'Continue')).toBeEnabled();
        await expect(button(region, 'Cancel')).toBeEnabled();
      } else if (story.kind === 'added') {
        await expect(button(region, 'Done')).toBeFocused();
        await expect(region.getByRole('button')).toHaveCount(1);
      } else if (story.kind === 'confirm') {
        const group = region.getByRole('group', { name: question, exact: true });
        const remove = button(group, 'Remove');
        const back = button(group, 'Back');
        if (story.id === 'removing') {
          await expect(remove).toHaveAttribute('aria-busy', 'true');
          await expect(back).toBeDisabled();
        } else {
          await expect(remove).toBeFocused();
          await expect(back).toBeEnabled();
        }
      } else if (story.kind === 'origin') {
        await expect(region.getByText('Add the key on the Passflow page.', { exact: true })).toBeVisible();
        await expect(button(region, 'Back')).toBeEnabled();
      } else if (story.id.startsWith('load-failed')) {
        await expect(button(region, 'Try again')).toBeEnabled();
      } else {
        await expect(region.getByRole('button')).toHaveCount(0);
      }
    });
  }
}

// WCAG 2.2, 2.5.8: a target is at least 24px high.
for (const [story, heading, role, name] of [
  ['banklockkeys--list', title, 'button', 'Remove Desk key'],
  ['banklockkeys--back-to-request', title, 'link', 'Back to the request'],
  ['banklockrequest--no-key', 'Delete the tenant', 'link', 'Add a bank-lock key'],
] as const) {
  test(`"${name}" is at least 24px high`, async ({ page }) => {
    const root = await openPushStory(page, `components-${story}`, 'Light', heading);
    const { height } = await boundsOf(root.getByRole(role, { name, exact: true }));
    expect(height).toBeGreaterThanOrEqual(24);
  });
}
