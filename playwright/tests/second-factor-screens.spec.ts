import { expect, test } from '../fixture';
import { expectScreenshot } from './screenshots.helpers';
import {
  openStoryIn,
  recoveryCodes,
  type StoryGroup,
  storybookUrl,
  storyGroups,
  storyId,
  type Theme,
  userRecovery,
} from './second-factor-screens.helpers';

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

type StoryIndex = { entries: Record<string, { id: string; title: string; type: 'story' | 'docs' }> };

/** Every story of the reworked screens with the themes it is shot in. A story that fixes its own theme is shot once. */
type Shot = { id: string; theme: Theme; pinned: boolean };

const shots: Shot[] = storyGroups.flatMap((group: StoryGroup) =>
  group.stories.flatMap((story): Shot[] => {
    const id = storyId(group, story);
    const pinned = group.pinned?.[story];
    if (pinned) return [{ id, theme: pinned, pinned: true }];
    return (['light', 'dark'] as const).map((theme) => ({ id, theme, pinned: false }));
  }),
);

test('the screenshot table lists every story of the reworked screens', async ({ request }) => {
  const response = await request.get(`${storybookUrl}/index.json`);
  expect(response.ok()).toBe(true);
  const index = (await response.json()) as StoryIndex;
  const catalog = Object.values(index.entries).filter((entry) => entry.type === 'story');

  for (const group of storyGroups) {
    const listed = group.stories.map((story) => storyId(group, story)).sort();
    const inCatalog = catalog
      .filter((entry) => entry.title === group.title)
      // The sign-in catalog holds many screens; only its recovery-codes states and the branded code step belong here.
      .filter((entry) => group !== recoveryCodes || /--two-factor-(recovery-codes|custom-brand)/.test(entry.id))
      .map((entry) => entry.id)
      .sort();
    expect(listed, group.title).toEqual(inCatalog);
  }
});

// The pictures replace the monospace font (see screenshots.css), so they cannot show that the shipped one is in use.
test('codes shown once use the shipped monospace font', async ({ page }) => {
  const shippedFont = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace';

  await openStoryIn(page, storyId(recoveryCodes, 'two-factor-recovery-codes'), 'light', 'light');
  await expect(page.locator('.passflow-2fa-recovery-code').first()).toHaveCSS('font-family', shippedFont);

  await openStoryIn(page, storyId(userRecovery, 'bypass-code'), 'light', 'light');
  await expect(page.locator('.passflow-user-recovery__code')).toHaveCSS('font-family', shippedFont);
});

for (const { id, theme, pinned } of shots) {
  test(`${id} looks as recorded in ${theme}`, async ({ page }) => {
    await openStoryIn(page, id, pinned ? undefined : theme, theme);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => Array.from(document.images).every((image) => image.complete));
    // The theme's colours arrive through transitions. A spinner's animation never ends, so only transitions are awaited.
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
    );

    // A still image of a focus ring or a hover state reads as a different control, so neither is recorded.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(0, 0);
    await expect(page.locator(':focus')).toHaveCount(0);

    await expectScreenshot(page, `${id}-${theme}.png`, {
      fullPage: true,
      // Two stable frames of a full page can take longer than the default wait on a busy runner.
      timeout: 20_000,
    });
  });
}
