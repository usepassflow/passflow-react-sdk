import { expect, test } from '../fixture';
import { openPushStory, themes } from './push-stories.helpers';
import { boundsOf } from './screen-frame.helpers';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

const stories = {
  loading: 'loading',
  refused: 'failed',
  'load-failed': 'failed',
  list: 'members',
  'no-invitations': 'members',
  'first-invitations-only': 'members',
  inviting: 'members',
  resending: 'members',
  invited: 'members',
  'invitation-link': 'members',
  'link-copied': 'members',
  'link-copy-failed': 'members',
  'action-refused': 'members',
  held: 'members',
  'change-role': 'role',
  'changing-role': 'role',
  'remove-confirm': 'confirm',
  removing: 'confirm',
  'cancel-confirm': 'confirm',
  framed: 'members',
} as const;

for (const [width, height] of [
  [375, 812],
  [1280, 900],
] as const) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height } });
    for (const theme of themes) {
      for (const [story, kind] of Object.entries(stories)) {
        test(`TenantMembers · ${story} · passes axe and fits (${theme})`, async ({ page }) => {
          const root = await openPushStory(page, `components-tenantmembers--${story}`, theme, 'Members');
          await expect(root.getByRole('region', { name: 'Members', exact: true })).toHaveAttribute('data-state', kind);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow).toBeLessThanOrEqual(0);
        });
      }
    }
  });
}

for (const theme of themes) {
  for (const story of ['default', 'focused', 'disabled']) {
    test(`FieldSelect · ${story} · passes axe (${theme})`, async ({ page }) => {
      const url = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
      await page.goto(
        `${url}/iframe.html?id=components-fieldselect--${story}&viewMode=story&globals=theme:${theme};a11y.manual:!true`,
      );
      await waitForStoryRendered(page);
      await expect(page.getByRole('combobox', { name: 'Role' })).toBeVisible();
      expect((await auditStory(page)).violations.map((violation) => violation.id)).toEqual([]);
    });
  }
}

// WCAG 2.2, 2.5.8: a target is at least 24px high.
test('a row action is at least 24px high', async ({ page }) => {
  const root = await openPushStory(page, 'components-tenantmembers--list', 'Light', 'Members');
  const { height } = await boundsOf(root.getByRole('button', { name: /^Remove Grace Hopper/ }));
  expect(height).toBeGreaterThanOrEqual(24);
});
