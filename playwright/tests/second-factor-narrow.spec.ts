import { expect, test } from '../fixture';
import { openStoryIn, pushEnrolment, storyId, trustedDevices, userRecovery } from './second-factor-screens.helpers';

// The narrowest supported width.
test.use({ locale: 'en-US', timezoneId: 'UTC', viewport: { width: 375, height: 800 } });

// The recovery actions are rows with a label and a description under it. The description is body text and may wrap;
// the label may not.
const descriptions = [
  'Lets the user set up a new authenticator app. Works for 24 hours and removes their trusted devices.',
  'Removes their authenticator app, recovery codes and trusted devices. They set up two-factor again at their next sign-in. Passkeys stay.',
  'Lets the user sign in once without two-factor, within 15 minutes.',
];

type Measured = {
  name: string;
  lines: number;
  textHeight: number;
  lineHeight: number;
  overflowsBox: boolean;
  leavesButton: boolean;
};

for (const group of [trustedDevices, userRecovery, pushEnrolment]) {
  for (const story of group.stories) {
    test(`${storyId(group, story)} keeps every button and row link on one line at 375px`, async ({ page }) => {
      const root = await openStoryIn(page, storyId(group, story), 'light', 'light');
      await page.evaluate(() => document.fonts.ready);

      const measured = await root.evaluate((element, skipped): Measured[] => {
        const results: Measured[] = [];
        for (const button of Array.from(element.querySelectorAll<HTMLElement>('button, a[href], [role="button"]'))) {
          const box = button.getBoundingClientRect();
          if (box.width === 0 || box.height === 0) continue;
          const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const text = node.textContent?.trim() ?? '';
            const parent = node.parentElement;
            if (!text || !parent || skipped.includes(text)) continue;
            const style = getComputedStyle(parent);
            if (style.visibility === 'hidden' || style.display === 'none') continue;
            // Text kept for assistive technology only sits in a box clipped to a pixel: it is not a visible label.
            let clipped = false;
            for (let box: HTMLElement | null = parent; box && box !== button; box = box.parentElement) {
              const size = box.getBoundingClientRect();
              if (getComputedStyle(box).overflow !== 'visible' && (size.width <= 1 || size.height <= 1)) clipped = true;
            }
            if (clipped) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0 && rect.height > 0);
            if (rects.length === 0) continue;
            const tops = new Set(rects.map((rect) => Math.round(rect.top)));
            const top = Math.min(...rects.map((rect) => rect.top));
            const bottom = Math.max(...rects.map((rect) => rect.bottom));
            const fontSize = Number.parseFloat(style.fontSize);
            const lineHeight = style.lineHeight === 'normal' ? fontSize * 1.2 : Number.parseFloat(style.lineHeight);
            results.push({
              name: `${button.getAttribute('aria-label') ?? button.textContent?.trim() ?? ''} / "${text}"`,
              lines: tops.size,
              textHeight: bottom - top,
              lineHeight,
              overflowsBox: button.scrollWidth > button.clientWidth + 1,
              leavesButton: rects.some((rect) => rect.left < box.left - 0.5 || rect.right > box.right + 0.5),
            });
          }
        }
        return results;
      }, descriptions);

      const wrapped = measured.filter((item) => item.lines > 1 || item.textHeight > item.lineHeight * 1.5);
      expect(wrapped, 'labels on more than one line').toEqual([]);
      const overflowing = measured.filter((item) => item.overflowsBox || item.leavesButton);
      expect(overflowing, 'labels wider than their button').toEqual([]);
      // Nothing pushes the page wider than the viewport.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    });
  }
}
