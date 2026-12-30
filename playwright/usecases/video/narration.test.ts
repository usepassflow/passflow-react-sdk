import { describe, expect, it } from 'vitest';
import { movesOf } from './narration';

const typed = (keys: number) => ({ keys, delay: 45 });

describe('movesOf', () => {
  it('keeps the usual typing speed when there is time', () => {
    expect(movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [18])).toEqual([
      { delay: 45 },
      { delay: 45 },
      { at: 18 },
    ]);
  });

  it('types faster when the word comes early', () => {
    const [email, password, button] = movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [14]);
    expect(email?.delay).toBeGreaterThanOrEqual(20);
    expect(email?.delay).toBeLessThan(45);
    expect(password?.delay).toBe(email?.delay);
    expect(button?.at).toBe(14);
  });

  it('names the step and the seconds when the typing does not fit', () => {
    expect(() => movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [12])).toThrow(
      /^2fa: step "Sign in": the typing before click 1 needs 3\.6 s and has 2\.0 s/,
    );
  });

  it('gives each word its click, in order, and holds no other', () => {
    expect(movesOf('Choose', [{}, typed(6), {}, {}], 0, [4, 9]).map(({ at }) => at)).toEqual([4, undefined, 9, undefined]);
  });

  it('names the typed fields of a step without a click', () => {
    expect(movesOf('Type the code', [{ keys: 6, delay: 120 }], 20, [28])).toEqual([{ at: 28, delay: 120 }]);
  });

  it('refuses more words than clicks', () => {
    expect(() => movesOf('2fa: step "Sign in"', [typed(19), {}], 10, [18, 20])).toThrow(
      '"at" names 2 clicks and the step has 1',
    );
  });
});
