import type { Page } from '@playwright/test';
import { expect, test } from '../fixture';
import { appOrigin } from '../tests/email-verification.helpers';
import { assertEntry, type CatalogueEntry, pickServed, SERVED_AS_WRITTEN, SERVED_BASE } from './entry';

const pad = (n: number) => String(n).padStart(2, '0');
const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Registers one catalogue entry as one Playwright test. Throws while the file loads when its metadata is wrong. */
export function catalogueEntry(entry: CatalogueEntry): void {
  assertEntry(entry);
  const lane = entry.kind === 'reference' ? 'reference' : entry.surface;
  const tag = [...new Set(['@catalogue', `@${lane}`, `@${entry.family}`, ...(entry.tags ?? [])])];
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
      : [{ type: 'mocks from', description: entry.mocksFrom.join(', ') }]),
  ];

  if (entry.kind === 'reference') {
    test.skip(entry.title, { tag, annotation }, () => {});
    return;
  }
  if (entry.use) test.use(entry.use);

  test(entry.title, { tag, annotation }, async ({ page }, info) => {
    await info.attach('config.json', { body: JSON.stringify(entry.config, null, 2), contentType: 'application/json' });

    let requested = false;
    const served: Promise<unknown>[] = [];
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === '/app/settings') requested = true;
    });
    page.on('response', (response) => {
      const isSettings =
        response.request().method() === 'GET' && response.ok() && new URL(response.url()).pathname === '/app/settings';
      // A body lost to a navigation is dropped below, not compared.
      if (isSettings) served.push(response.json().catch(() => undefined));
    });
    // Nothing reaches a real host: page.route handlers win over this one, so only unmocked requests abort.
    await page.context().route(
      (url) => url.protocol.startsWith('http') && url.origin !== appOrigin,
      (route) => route.abort(),
    );
    await entry.mocks(page, entry.config);

    for (const [index, step] of entry.steps.entries()) {
      await test.step(step.title, async (current) => {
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
    if (bodies.length === 0) {
      info.annotations.push({
        type: 'served settings',
        description: requested
          ? 'fetched, but no settings body could be read; not checked'
          : 'not fetched by this page; config.app is documentation here',
      });
      return;
    }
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
  });
}
