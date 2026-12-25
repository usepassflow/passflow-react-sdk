// @vitest-environment node
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { assertEntry, type CatalogueEntry } from './entry';

// Importing an entry file with the runner replaced runs only its top level: no mock, step or browser.
const registered = vi.hoisted((): unknown[] => []);
vi.mock('./runner', () => ({ catalogueEntry: (entry: unknown) => registered.push(entry) }));

const files = Object.entries(import.meta.glob('../tests/catalogue/**/*.catalogue.ts'));
const fileById = new Map<string, string>();

it('finds the catalogue entries', () => {
  expect(files.length).toBeGreaterThan(0);
});

it.each(files)('%s registers one valid entry named after its file', async (file, load) => {
  registered.length = 0;
  await load();
  expect(registered, 'entries registered by the file').toHaveLength(1);
  const entry = registered[0] as CatalogueEntry;
  assertEntry(entry);
  expect(entry.id, 'id must be the file name').toBe(basename(file, '.catalogue.ts'));
  expect(fileById.get(entry.id), `id ${entry.id} is already used`).toBeUndefined();
  fileById.set(entry.id, file);
  const sources = entry.kind === 'reference' ? [] : entry.mocksFrom;
  expect(
    sources.filter((source) => !existsSync(join(import.meta.dirname, '../tests', source))),
    'mocksFrom names files that do not exist',
  ).toEqual([]);
});
