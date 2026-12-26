import type { Locator } from '@playwright/test';

/** The left edge of what the user sees: the box when it has a fill or a border, else the text or icon in it. */
export const drawnLeft = (locator: Locator) =>
  locator.evaluate((element) => {
    const style = getComputedStyle(element);
    const hasBox = style.backgroundColor !== 'rgba(0, 0, 0, 0)' || Number.parseFloat(style.borderLeftWidth) > 0;
    if (hasBox) return element.getBoundingClientRect().left;
    const content = document.createRange();
    content.selectNodeContents(element);
    return content.getBoundingClientRect().left;
  });
