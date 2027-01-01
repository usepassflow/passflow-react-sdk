// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { listEntry, mergeRows, secondTry } from './reporter';

const file = 'playwright/tests/usecases/05-second-factor/01-2fa-totp.usecase.ts';
const annotations = [
  { type: 'id', description: '2fa-totp' },
  { type: 'docs', description: 'https://docs.usepassflow.com/guides/two-factor#how-it-works' },
  { type: 'summary', description: 'The user types a code and is signed in.' },
];
const shared = {
  id: '2fa-totp',
  title: 'Type a code',
  section: 'Second factor',
  docs: 'https://docs.usepassflow.com/guides/two-factor#how-it-works',
  summary: 'The user types a code and is signed in.',
  seconds: 12.3,
};

describe('listEntry', () => {
  it('lists a shown flow with its docs section beside the section of its folder', () => {
    const test = {
      title: 'Type a code',
      tags: ['@usecase', '@sdk'],
      annotations: [...annotations, { type: 'docs section', description: 'Authentication' }],
    };
    expect(listEntry(test, file, 12.34)).toStrictEqual({
      ...shared,
      surface: 'sdk',
      docsSection: 'Authentication',
      hiddenFromDocs: false,
    });
  });

  it('marks a hidden flow and leaves out the docs section it does not have', () => {
    const test = {
      title: 'Type a code',
      tags: ['@usecase', '@hosted'],
      annotations: [...annotations, { type: 'hidden from docs', description: 'not on the docs page of the videos' }],
    };
    expect(listEntry(test, file, 12.34)).toStrictEqual({ ...shared, surface: 'hosted', hiddenFromDocs: true });
  });
});

describe('secondTry', () => {
  it('names the flow and the first line of the error, without its colors', () => {
    expect(secondTry('2fa-totp', '\x1b[31mError: The click came late\x1b[39m\n    at recorder.ts:186')).toBe(
      '2fa-totp: needed a second try. The first one: Error: The click came late',
    );
  });
});

describe('mergeRows', () => {
  const row = (id: string, title = id) => ({ ...shared, id, title, surface: 'sdk', hiddenFromDocs: false });

  it('replaces the row of the same id', () => {
    expect(mergeRows([row('a', 'Old title'), row('b')], row('a', 'New title'), ['a', 'b'])).toEqual([
      row('a', 'New title'),
      row('b'),
    ]);
  });

  it('keeps the order of the ids', () => {
    expect(mergeRows([row('c'), row('a')], row('b'), ['a', 'b', 'c'])).toEqual([row('a'), row('b'), row('c')]);
  });

  it('drops an old row without a summary', () => {
    const old = JSON.parse('{ "id": "a", "title": "a" }');
    expect(mergeRows([old, row('b')], row('c'), ['a', 'b', 'c'])).toEqual([row('b'), row('c')]);
  });
});
