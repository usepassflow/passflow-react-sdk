// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type Address, barsOf, toHtml } from './render';

const page = (at: number, rest: string, tabs = ['Acme Portal'], front = 0): Address => ({
  at,
  host: 'app.example.com',
  rest,
  tabs,
  front,
});
const times = (list: Address[]) => list.map(({ at, rest }) => [at, rest]);

describe('toHtml', () => {
  it('keeps an article with the next word, also before a word with a hyphen', () => {
    expect(toHtml('A page that needs a sign-in, with the form in an app')).toBe(
      'A&nbsp;page that needs a&nbsp;<span style="white-space: nowrap">sign-in,</span> with the&nbsp;form in an&nbsp;app',
    );
  });

  it('leaves a word that only ends like an article', () => {
    expect(toHtml('Scan data, then breathe')).toBe('Scan data, then breathe');
  });
});

describe('barsOf', () => {
  it('counts from the start of the video and drops what is over before it', () => {
    expect(times(barsOf([page(1, '/a'), page(2, '/b'), page(9, '/c')], [], 5, 20))).toEqual([
      [-3, '/b'],
      [4, '/c'],
    ]);
  });

  it('keeps the old address while the old picture is held', () => {
    const held = [{ start: 4, end: 6 }];
    expect(times(barsOf([page(0, '/a'), page(3.9, '/b'), page(5, '/c'), page(8, '/d')], held, 0, 20))).toEqual([
      [0, '/a'],
      [6, '/c'],
      [8, '/d'],
    ]);
  });

  it('keeps the same address when another tab comes to the front', () => {
    const tabs = ['Acme Portal', 'Acme Portal'];
    const list = [page(0, '/a'), page(3, '/a', tabs, 1), page(5, '/a', tabs, 0), page(6, '/a', tabs, 0)];
    expect(barsOf(list, [], 0, 20)).toEqual(list.slice(0, 3));
  });

  it('draws the same address once', () => {
    expect(times(barsOf([page(0, '/a'), page(3, '/a'), page(5, '/b')], [], 0, 20))).toEqual([
      [0, '/a'],
      [5, '/b'],
    ]);
  });
});
