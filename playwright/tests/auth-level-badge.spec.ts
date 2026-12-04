import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { auditStory, waitForStoryRendered } from './storybook.helpers';

const storybook = process.env.STORYBOOK_URL ?? 'http://localhost:6107';
const themes = ['Light', 'Dark'] as const;
type Theme = (typeof themes)[number];
const terms = /acr|aal|nist|assurance/i;
const levels = ['None', 'Single-factor', 'Multi-factor', 'Hardware-bound'] as const;
const variants = (['small', 'large'] as const).flatMap((size) => [
  ...levels.map((name, strength) => ({
    slug: `${name.toLowerCase()}-${size}`,
    region: `${name} ${size}`,
    strength,
    showName: true,
  })),
  { slug: `name-hidden-${size}`, region: `Name hidden ${size}`, strength: 2, showName: false },
]);

test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } });

async function openStory(page: Page, slug: string, theme: Theme) {
  const globals = `theme:${theme};a11y.manual:!true`;
  await page.goto(`${storybook}/iframe.html?id=components-authlevelbadge--${slug}&viewMode=story&globals=${globals}`);
  await waitForStoryRendered(page);
  await expect(page.locator('html')).toContainClass(`storybook-passflow-${theme.toLowerCase()}`);
  return page.locator('#storybook-root');
}

async function finishStory(page: Page, root: Locator, slug: string, theme: Theme) {
  expect(await root.innerText()).not.toMatch(terms);
  expect(await root.ariaSnapshot()).not.toMatch(terms);
  expect((await auditStory(page)).violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);

  const dir = process.env.AUTH_BADGE_SHOTS_DIR;
  if (dir) {
    await mkdir(dir, { recursive: true });
    await page.screenshot({ path: join(dir, `${slug}-${theme.toLowerCase()}.png`), fullPage: true });
  }
}

async function checkBadge(scope: Locator, strength: number, showName: boolean) {
  const name = levels[strength] ?? '';
  const badge = scope.getByRole('img', { name: `Sign-in strength: ${name}`, exact: true });
  await expect(badge).toHaveCount(1);
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText(showName ? name : '', { useInnerText: true });

  const bars = badge.locator('[data-filled]');
  await expect(bars).toHaveCount(3);
  const geometry = await bars.evaluateAll((elements) =>
    elements
      .map((el) => {
        const { left, right, width, height } = el.getBoundingClientRect();
        return {
          left,
          right,
          width,
          height,
          fill: el.getAttribute('data-filled'),
          visibility: getComputedStyle(el).visibility,
        };
      })
      .sort((a, b) => a.left - b.left),
  );
  for (const [i, bar] of geometry.entries()) {
    expect(bar.fill, `bar ${i + 1} of ${name}`).toBe(String(i < strength));
    expect(bar.visibility).toBe('visible');
    expect(bar.width).toBeGreaterThan(0);
    const previous = geometry[i - 1];
    expect(bar.height).toBeGreaterThan(previous?.height ?? 0);
    if (previous) expect(bar.left).toBeGreaterThanOrEqual(previous.right);
  }
  return { badge, bars, markHeight: geometry[2]?.height ?? 0 };
}

// Use the browser's CSS color parser and sRGB compositing. Two samples are enough:
// the painted mark and the adjacent surface. Both inherit ancestor backgrounds and opacity.
async function barContrast(bar: Locator) {
  return bar.evaluate((element) => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 1;
    const ctx = canvas.getContext('2d')!;
    const style = getComputedStyle(element);
    const filled = element.getAttribute('data-filled') === 'true';
    if (!filled && (parseFloat(style.borderTopWidth) === 0 || ['none', 'hidden'].includes(style.borderTopStyle))) {
      throw new Error('Unfilled bar has no painted outline');
    }

    ctx.fillStyle = style.backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    const interior = ctx.getImageData(0, 0, 1, 1).data;
    if (!filled) {
      ctx.fillStyle = style.borderTopColor;
      ctx.fillRect(0, 0, 1, 1);
      const outline = ctx.getImageData(0, 0, 1, 1).data;
      if (outline.every((v, i) => v === interior[i])) throw new Error('Unfilled bar looks solid');
    }
    for (let node: Element | null = element; node; node = node.parentElement) {
      const paint = getComputedStyle(node);
      if (node !== element) {
        ctx.globalCompositeOperation = 'destination-over';
        ctx.fillStyle = paint.backgroundColor;
        ctx.fillRect(0, 0, 2, 1);
      }
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = `rgba(0, 0, 0, ${paint.opacity})`;
      ctx.fillRect(0, 0, 2, 1);
    }
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 2, 1);
    const pixels = ctx.getImageData(0, 0, 2, 1).data;
    const linear = (byte = 0) => {
      const s = byte / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    const luminance = (i: number) =>
      0.2126 * linear(pixels[i]) + 0.7152 * linear(pixels[i + 1]) + 0.0722 * linear(pixels[i + 2]);
    const mark = luminance(0);
    const surface = luminance(4);
    return (Math.max(mark, surface) + 0.05) / (Math.min(mark, surface) + 0.05);
  });
}

for (const theme of themes) {
  test.describe(theme, () => {
    // TEST-6, TEST-7: REQ-5, REQ-9, REQ-10, REQ-11, REQ-12, REQ-13, REQ-15
    for (const { slug, strength, showName } of [...variants, { slug: 'from-acr', strength: 2, showName: true }]) {
      test(`${slug} shows ${levels[strength]} with ${strength} filled bars`, async ({ page }) => {
        const root = await openStory(page, slug, theme);
        await expect(root.getByRole('img')).toHaveCount(1);
        const { badge, bars } = await checkBadge(root, strength, showName);
        for (const bar of await bars.all()) {
          expect(await barContrast(bar), 'bar-to-surface contrast').toBeGreaterThanOrEqual(3);
        }

        // Start just before the badge, independent of any Storybook chrome in the tab order.
        await badge.evaluate((el) => {
          const start = document.createElement('button');
          el.before(start);
          start.focus();
          start.remove();
        });
        await page.keyboard.press('Tab');
        expect(await badge.evaluate((el) => el.contains(document.activeElement))).toBe(false);
        await finishStory(page, root, slug, theme);
      });
    }

    // TEST-8: REQ-5, REQ-9, REQ-10, REQ-11, REQ-15
    for (const slug of theme === 'Dark' ? ['all-levels', 'all-levels-dark'] : ['all-levels']) {
      test(`${slug} shows the expected badge in each of ten named regions`, async ({ page }) => {
        const root = await openStory(page, slug, theme);
        await expect(root.getByRole('region')).toHaveCount(10);
        await expect(root.getByRole('img')).toHaveCount(10);
        const heights = new Map<string, number>();
        for (const variant of variants) {
          const region = root.getByRole('region', { name: variant.region, exact: true });
          const { markHeight } = await checkBadge(region, variant.strength, variant.showName);
          heights.set(variant.slug, markHeight);
        }
        for (const name of [...levels.map((n) => n.toLowerCase()), 'name-hidden']) {
          expect(heights.get(`${name}-large`)).toBeGreaterThan(heights.get(`${name}-small`)!);
        }
        await finishStory(page, root, slug, theme);
      });
    }

    // TEST-9: REQ-5, REQ-9, REQ-10, REQ-15
    test('in-security-settings shows Hardware-bound above the preferred method list', async ({ page }) => {
      const slug = 'in-security-settings';
      const root = await openStory(page, slug, theme);
      const { badge } = await checkBadge(root, 3, true);
      const list = root.getByRole('list', { name: 'Preferred sign-in method', exact: true });
      await expect(list).toBeVisible();
      const [badgeBox, listBox] = await Promise.all([badge.boundingBox(), list.boundingBox()]);
      expect(badgeBox).not.toBeNull();
      expect(listBox).not.toBeNull();
      expect(badgeBox!.y + badgeBox!.height).toBeLessThanOrEqual(listBox!.y);
      await finishStory(page, root, slug, theme);
    });
  });
}
