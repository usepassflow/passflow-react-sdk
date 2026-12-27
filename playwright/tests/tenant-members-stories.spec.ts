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
  'more-invitations': 'members',
  'invite-without-role': 'members',
  inviting: 'members',
  resending: 'members',
  invited: 'members',
  'invitation-link': 'members',
  'link-copied': 'members',
  'link-copy-failed': 'members',
  'action-refused': 'members',
  held: 'members',
  'change-role': 'role',
  'change-several-roles': 'role',
  'changing-role': 'role',
  'remove-confirm': 'confirm',
  removing: 'confirm',
  'cancel-confirm': 'confirm',
  framed: 'members',
  'framed-change-role': 'role',
} as const;

// Storybook only logs a failed check of a story's own play function.
let failedChecks: string[] = [];
test.beforeEach(({ page }) => {
  failedChecks = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && message.text().includes('expect(')) failedChecks.push(message.text());
  });
});
test.afterEach(() => expect(failedChecks).toEqual([]));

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
  for (const story of ['default', 'focused', 'placeholder', 'disabled']) {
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

// axe skips disabled fields, so the contrast is measured here.
for (const theme of themes) {
  test(`the role in a locked field stays readable (${theme})`, async ({ page }) => {
    const root = await openPushStory(page, 'components-tenantmembers--inviting', theme, 'Members');
    const contrast = await root.getByRole('combobox', { name: 'Role' }).evaluate((field) => {
      const luminance = (color: string) => {
        const context = new OffscreenCanvas(1, 1).getContext('2d');
        if (!context) throw new Error('no canvas to read the colour with');
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        const [r = 0, g = 0, b = 0] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
          const value = channel / 255;
          return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const { color, backgroundColor, opacity } = getComputedStyle(field);
      // Browsers fade a disabled select on top of its colours, which would make the ratio below untrue.
      if (opacity !== '1') throw new Error(`the field is faded to ${opacity}`);
      const [dark = 0, light = 0] = [luminance(color), luminance(backgroundColor)].sort((a, b) => a - b);
      return (light + 0.05) / (dark + 0.05);
    });
    expect(contrast).toBeGreaterThanOrEqual(4.5);
  });
}

test.describe('without the page frame', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('everything starts at one left edge, and the invite button stands in line with its fields', async ({ page }) => {
    const root = await openPushStory(page, 'components-tenantmembers--list', 'Light', 'Members');
    const { x } = await boundsOf(root.getByRole('heading', { name: 'Invite someone' }));
    // The heading's box is as wide as the card, so its text is measured.
    const title = root.getByRole('heading', { level: 2 });
    expect(await title.evaluate((heading) => getComputedStyle(heading).textAlign)).toBe('start');
    for (const part of [
      title,
      root.getByText('Email (optional)'),
      root.getByText('Olga Owner'),
      root.getByText('Open invitations'),
    ]) {
      expect((await boundsOf(part)).x).toBeCloseTo(x, 0);
    }
    const email = await boundsOf(root.getByRole('textbox', { name: 'Email (optional)' }));
    const role = await boundsOf(root.getByRole('combobox', { name: 'Role' }));
    const button = await boundsOf(root.getByRole('button', { name: 'Invite' }));
    for (const box of [role, button]) {
      expect(Math.abs(box.y - email.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(box.height - email.height)).toBeLessThanOrEqual(1);
    }
    expect(button.x).toBeGreaterThan(role.x + role.width);
  });

  test('the answers to a question stand together on the left', async ({ page }) => {
    const root = await openPushStory(page, 'components-tenantmembers--change-role', 'Light', 'Members');
    const { x } = await boundsOf(root.getByRole('heading', { name: 'Members' }));
    const change = await boundsOf(root.getByRole('button', { name: 'Change role' }));
    const back = await boundsOf(root.getByRole('button', { name: 'Back' }));
    expect(change.x).toBeCloseTo(x, 0);
    expect(back.y).toBe(change.y);
    expect(back.x - (change.x + change.width)).toBeLessThanOrEqual(16);
  });

  test('on a narrow screen the invite button takes the whole row', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const root = await openPushStory(page, 'components-tenantmembers--list', 'Light', 'Members');
    const email = await boundsOf(root.getByRole('textbox', { name: 'Email (optional)' }));
    const button = await boundsOf(root.getByRole('button', { name: 'Invite' }));
    expect(Math.abs(button.width - email.width)).toBeLessThanOrEqual(2);
    expect(button.y).toBeGreaterThan(email.y + email.height);
  });
});

// WCAG 2.2, 2.5.8: a target is at least 24px high.
test('a row action is at least 24px high', async ({ page }) => {
  const root = await openPushStory(page, 'components-tenantmembers--list', 'Light', 'Members');
  const { height } = await boundsOf(root.getByRole('button', { name: /^Remove Grace Hopper/ }));
  expect(height).toBeGreaterThanOrEqual(24);
});
