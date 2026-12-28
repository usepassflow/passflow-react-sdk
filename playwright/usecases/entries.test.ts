// @vitest-environment node
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { expect, it, vi } from 'vitest';
import { assertEntry, type Usecase } from './entry';

// Importing an entry file with the runner replaced runs only its top level: no mock, step or browser.
const registered = vi.hoisted((): unknown[] => []);
vi.mock('./runner', () => ({ usecase: (entry: unknown) => registered.push(entry) }));

const files = Object.entries(import.meta.glob('../tests/usecases/**/*.usecase.ts'));
const fileById = new Map<string, string>();

it('finds the use cases', () => {
  expect(files.length).toBeGreaterThan(0);
});

it.each(files)('%s registers one valid entry named after its file', async (file, load) => {
  registered.length = 0;
  await load();
  expect(registered, 'entries registered by the file').toHaveLength(1);
  const entry = registered[0] as Usecase;
  assertEntry(entry);
  expect(file, 'the folder and the file name start with a two-digit number').toMatch(/\/\d{2}-[^/]+\/\d{2}-[^/]+$/);
  expect(entry.id, 'id must be the file name without its number').toBe(basename(file, '.usecase.ts').slice(3));
  expect(fileById.get(entry.id), `id ${entry.id} is already used`).toBeUndefined();
  fileById.set(entry.id, file);
  const sources = entry.kind === 'reference' ? [] : entry.mocksFrom;
  expect(
    sources.filter((source) => !existsSync(join(import.meta.dirname, '../tests', source))),
    'mocksFrom names files that do not exist',
  ).toEqual([]);
});
