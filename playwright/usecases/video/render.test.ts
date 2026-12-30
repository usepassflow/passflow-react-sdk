// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { type Address, barsOf } from './render';

const page = (at: number, rest: string): Address => ({ at, host: 'app.example.com', rest, tab: 'Acme Portal' });
const times = (list: Address[]) => list.map(({ at, rest }) => [at, rest]);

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

  it('draws the same address once', () => {
    expect(times(barsOf([page(0, '/a'), page(3, '/a'), page(5, '/b')], [], 0, 20))).toEqual([
      [0, '/a'],
      [5, '/b'],
    ]);
  });
});
