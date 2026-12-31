import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin } from '../tests/email-verification.helpers';
import { assertEntry, pickServed, SERVED_AS_WRITTEN, SERVED_BASE, type Usecase } from './entry';

/** Films each step when USECASE_VIDEO is set (video/record.sh). Any other run loads none of it. */
const video = process.env.USECASE_VIDEO ? import('./video/recorder') : undefined;

const pad = (n: number) => String(n).padStart(2, '0');
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Nothing reaches a real host: page.route handlers win over this one, so only unmocked requests abort. */
const blockOtherOrigins = (context: BrowserContext) =>
  context.route(
    (url) => url.protocol.startsWith('http') && url.origin !== appOrigin,
    (route) => route.abort(),
  );

const secondBrowsers: BrowserContext[] = [];

/** A page in a second browser, with the options and the block of the first. The runner closes it when the test ends. */
export async function openSecondBrowser(page: Page): Promise<Page> {
  const browser = page.context().browser();
  if (!browser) throw new Error('The page has no browser to open a second context in');
  // Playwright gives a context made during a test the `use` options of its project.
  const context = await browser.newContext();
  secondBrowsers.push(context);
  await blockOtherOrigins(context);
  const secondPage = await context.newPage();
  await secondPage.emulateMedia({ reducedMotion: 'reduce' });
  return secondPage;
}

/** Registers one use case as one Playwright test. Throws while the file loads when its metadata is wrong. */
export function usecase(entry: Usecase): void {
  assertEntry(entry);
  const lane = entry.kind === 'reference' ? 'reference' : entry.surface;
  const tag = [...new Set(['@usecase', `@${lane}`, `@${entry.family}`, ...(entry.tags ?? [])])];
  const annotation = [
    { type: 'id', description: entry.id },
    { type: 'description', description: entry.description },
    { type: 'docs', description: entry.docs },
    { type: 'config', description: JSON.stringify(entry.config) },
    ...(entry.kind === 'reference'
      ? [
          { type: 'server test', description: entry.serverTest },
          ...(entry.run ? [{ type: 'run it (usepassflow/passflow)', description: entry.run }] : []),
        ]
      : [
          { type: 'summary', description: entry.summary },
          ...(entry.docsSection ? [{ type: 'docs section', description: entry.docsSection }] : []),
          ...(entry.hiddenFromDocs ? [{ type: 'hidden from docs', description: 'not on the docs page of the videos' }] : []),
          { type: 'mocks from', description: entry.mocksFrom.join(', ') },
        ]),
  ];

  if (entry.kind === 'reference') {
    test.skip(entry.title, { tag, annotation }, () => {});
    return;
  }

  test.afterEach(() => Promise.all(secondBrowsers.splice(0).map((context) => context.close())));

  test(entry.title, { tag, annotation }, async ({ page }, info) => {
    await info.attach('config.json', { body: JSON.stringify(entry.config, null, 2), contentType: 'application/json' });

    let requested = false;
    const refused: number[] = [];
    const served: Promise<unknown>[] = [];
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === '/app/settings') requested = true;
    });
    page.on('response', (response) => {
      if (response.request().method() !== 'GET' || new URL(response.url()).pathname !== '/app/settings') return;
      // A body lost to a navigation is dropped below, not compared.
      if (response.ok()) served.push(response.json().catch(() => undefined));
      else refused.push(response.status());
    });
    await blockOtherOrigins(page.context());
    const film = await (await video)?.startFilm(entry, page, info);
    await entry.mocks(page, entry.config);

    for (const [index, step] of entry.steps.entries()) {
      await test.step(step.title, async (current) => {
        if (film) return film.step(index, () => step.run(page));
        const shown: Page = (await step.run(page)) ?? page;
        await current.attach(`${pad(index + 1)}-${slug(step.title)}.png`, {
          // Ends running transitions first: a button that was just enabled would otherwise look disabled.
          body: await shown.screenshot({ animations: 'disabled' }),
          contentType: 'image/png',
        });
      });
    }

    const bodies = (await Promise.all(served)).filter(
      (body): body is Record<string, unknown> => typeof body === 'object' && body !== null,
    );
    if (!requested) {
      info.annotations.push({
        type: 'served settings',
        description: 'not fetched by this page; config.app is documentation here',
      });
      await film?.finish();
      return;
    }
    expect(refused, '/app/settings answered with an error status').toEqual([]);
    expect(bodies.length, 'the page asked for /app/settings and no answer could be read').toBeGreaterThan(0);
    await info.attach('served-app-settings.json', {
      body: JSON.stringify(bodies.at(-1), null, 2),
      contentType: 'application/json',
    });
    // Guards that serveApp was the only owner of /app/settings: another helper's route would answer something else.
    const expected = { ...pickServed(SERVED_BASE), ...pickServed(entry.config.app ?? {}) };
    await test.step('Check the served settings against the config', () => {
      for (const [index, body] of bodies.entries()) {
        for (const key of SERVED_AS_WRITTEN) {
          expect(
            body[key],
            `/app/settings response ${index + 1}: ${key} differs from config.app (or from SERVED_BASE when config.app leaves it out)`,
          ).toEqual(expected[key]);
        }
      }
    });
    // The video replaces the one before it, so it is made only when every check has passed.
    await film?.finish();
  });
}
