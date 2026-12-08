import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Resolves once Storybook has finished rendering the selected story, or failed to. */
export async function waitForStoryRendered(page: Page) {
  await page.waitForFunction(() => {
    const phase = (window as { __STORYBOOK_PREVIEW__?: { currentRender?: { phase?: string } } }).__STORYBOOK_PREVIEW__
      ?.currentRender?.phase;
    return phase !== undefined && ['completed', 'afterEach', 'finished', 'errored', 'aborted'].includes(phase);
  });
  await expect(page.locator('body')).not.toHaveClass(/sb-show-errordisplay/);
  // The theme decorator sets its class on <html> after the story's first render, and the new colours then arrive
  // through CSS colour transitions. Wait for the class and for running transitions (not animations: a spinner's never
  // ends), or a contrast audit or screenshot reads a half-themed page.
  await expect(page.locator('html')).toHaveClass(/storybook-passflow-(light|dark|brand)/);
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => !(animation instanceof CSSTransition) || animation.playState !== 'running'),
  );
  // Text is laid out in the fallback font until the web font arrives, and its width changes by a fraction of a pixel
  // when it does: a size or position read before that differs from one read after.
  await page.evaluate(() => document.fonts.ready);
}

/**
 * Runs the accessibility audit on the story. Open the story with Storybook's own audit off
 * (`&globals=a11y.manual:!true`): two audits cannot run on one page at once.
 */
export const auditStory = (page: Page): ReturnType<AxeBuilder['analyze']> =>
  new AxeBuilder({ page }).include('#storybook-root').analyze();
