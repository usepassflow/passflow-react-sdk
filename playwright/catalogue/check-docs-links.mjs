// Checks that every catalogue entry's docs link answers on the live docs site, anchors included. It needs the network, so
// it is not part of `pnpm test`: run `pnpm catalogue:docs`. A page that is not live yet is a failure like any other.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { JSDOM } from 'jsdom';

const root = path.resolve(import.meta.dirname, '../..');
const SITEMAP = 'https://docs.usepassflow.com/sitemap.xml';
const withoutTrailingSlash = (url) => url.replace(/\/+$/, '');

/** The `id` and `docs` annotations of every catalogue test, from Playwright's own list. No web server starts. */
const listEntries = () => {
  const list = spawnSync(
    path.join(root, 'node_modules/.bin/playwright'),
    ['test', '-c', 'playwright/playwright.config.ts', '--project=catalogue', '--list', '--reporter=json'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (list.status !== 0) throw new Error(`Playwright could not list the catalogue:\n${list.stdout}${list.stderr}`);
  // A spec's own `file` is the runner's, which registers every test; the suite's is the entry file.
  const tests = (suite) => [...(suite.specs ?? []).flatMap((spec) => spec.tests), ...(suite.suites ?? []).flatMap(tests)];
  const only = (test, type) => {
    const found = test.annotations.filter((annotation) => annotation.type === type);
    return found.length === 1 ? found[0].description : undefined;
  };
  return JSON.parse(list.stdout).suites.flatMap((suite) =>
    tests(suite).map((test) => ({ file: suite.file, id: only(test, 'id'), docs: only(test, 'docs') })),
  );
};

const entries = listEntries();
const files = readdirSync(path.join(root, 'playwright/tests/catalogue'), { recursive: true }).filter((file) =>
  file.endsWith('.catalogue.ts'),
);
const problems = [];
if (entries.length !== files.length) {
  problems.push({ entry: '(all)', url: '', problem: `${entries.length} tests listed, ${files.length} entry files` });
}

const sitemapAnswer = await fetch(SITEMAP);
if (!sitemapAnswer.ok) throw new Error(`${SITEMAP} answered HTTP ${sitemapAnswer.status}`);
const sitemap = await sitemapAnswer.text();
const livePages = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => withoutTrailingSlash(match[1])));

const idsOf = (html) => new Set([...new JSDOM(html).window.document.querySelectorAll('[id]')].map((element) => element.id));

const pages = new Map();
const readPage = async (url) => {
  if (!pages.has(url)) {
    const response = await fetch(url);
    pages.set(url, { status: response.status, ids: idsOf(await response.text()) });
  }
  return pages.get(url);
};

for (const { file, id, docs } of entries) {
  const report = (problem) => problems.push({ entry: id ?? file, url: docs ?? '', problem });
  if (!id || !docs) {
    report(id ? 'no docs annotation' : 'no id annotation');
    continue;
  }
  const [url, anchor] = docs.split('#');
  let section = '';
  try {
    section = decodeURIComponent(anchor ?? '');
  } catch {
    report('badly encoded #anchor');
    continue;
  }
  if (!livePages.has(withoutTrailingSlash(url))) {
    report('not in sitemap');
    continue;
  }
  const page = await readPage(url);
  if (page.status !== 200) report(`HTTP ${page.status}`);
  else if (section && !page.ids.has(section)) report('no #anchor');
}

console.log(`Checked ${entries.length} entries (${files.length} entry files).`);
if (problems.length > 0) {
  console.table(problems);
  process.exit(1);
}
console.log('Every docs link answers.');
