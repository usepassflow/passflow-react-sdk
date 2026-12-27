import type { Locator, Page } from '@playwright/test';

/** The WCAG contrast ratio of two computed `rgb(…)` colours. */
export const contrast = (a: string, b: string): number => {
  const luminance = (colour: string) => {
    const [r = 0, g = 0, bl = 0] = (colour.match(/\d+(\.\d+)?/g) ?? []).slice(0, 3).map((c) => {
      const v = Number(c) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/** The button's colours as drawn: each one painted over everything behind it, so a see-through fill counts as what shows. */
export const drawn = (locator: Locator) =>
  locator.evaluate((element) => {
    const context = document.createElement('canvas').getContext('2d');
    if (!context) throw new Error('expected a canvas');
    // The canvas also reads `color(srgb …)`, the computed form of a mixed colour.
    const paint = (layers: string[]) => {
      context.clearRect(0, 0, 1, 1);
      for (const layer of layers) {
        context.fillStyle = layer;
        context.fillRect(0, 0, 1, 1);
      }
      const [r, g, b, alpha] = context.getImageData(0, 0, 1, 1).data;
      // The browser's own page colour cannot be read, so a guess here could be light on a dark page.
      if (alpha !== 255) throw new Error('nothing behind the button has a solid colour: put it on a card');
      return `rgb(${r}, ${g}, ${b})`;
    };
    const style = getComputedStyle(element);
    const behind: string[] = [];
    for (let node = element.parentElement; node; node = node.parentElement) {
      behind.unshift(getComputedStyle(node).backgroundColor);
    }
    const fill = [...behind, style.backgroundColor];
    return {
      card: paint(behind),
      surface: paint(fill),
      label: paint([...fill, style.color]),
      edge: style.borderTopWidth === '0px' ? undefined : paint([...fill, style.borderTopColor]),
    };
  });

/** The colour of a red icon as it shows, read from a picture: a CSS filter is not in any computed colour. */
export const strongestRed = async (page: Page, icon: Locator): Promise<number[]> => {
  const picture = (await icon.screenshot()).toString('base64');
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    if (!context) throw new Error('expected a canvas');
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, image.width, image.height).data;
    let best = [0, 0, 0];
    for (let at = 0; at < pixels.length; at += 4) {
      const [r = 0, g = 0, b = 0] = pixels.slice(at, at + 3);
      if (r - g > (best[0] ?? 0) - (best[1] ?? 0)) best = [r, g, b];
    }
    return best;
  }, picture);
};
