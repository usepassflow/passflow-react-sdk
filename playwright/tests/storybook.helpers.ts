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
}

/**
 * Runs the accessibility audit on the story. Storybook's own audit can be running on the page at that moment, and a
 * dev-server reload can replace the page; both pass, so the audit is tried again.
 */
export async function auditStory(page: Page): Promise<{ violations: { id: string; help: string }[] }> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await new AxeBuilder({ page }).include('#storybook-root').analyze();
    } catch (error) {
      const transient =
        error instanceof Error &&
        (error.message.includes('Axe is already running') || error.message.includes('Execution context was destroyed'));
      if (!transient || attempt === 4) throw error;
      await expect(page.locator('#storybook-root')).toBeVisible();
      await page.waitForTimeout(200);
    }
  }
}
