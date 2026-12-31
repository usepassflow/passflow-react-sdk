// @vitest-environment node
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { bestTake, judgeTake, padPauses, RATE, writeFlac } from './take.mjs';
import { budgetOf, creditsOf, main } from './voice.mjs';

const temporary = mkdtempSync(path.join(tmpdir(), 'voice-'));
const newFolder = () => mkdtempSync(path.join(temporary, 'folder-'));
afterAll(() => rmSync(temporary, { recursive: true }));

/** Tones between the given seconds, silence elsewhere. */
const tones = (seconds: number, ...parts: [from: number, to: number][]) =>
  Int16Array.from({ length: seconds * RATE }, (_, index) =>
    parts.some(([from, to]) => index >= from * RATE && index < to * RATE) ? 8000 * Math.sin(index / 50) : 0,
  );

describe('padPauses', () => {
  const words = ['One.', 'Two.'];

  it('makes a short pause one second long and moves the words after it', () => {
    const times = [
      { start: 0, end: 1 },
      { start: 1.4, end: 2 },
    ];
    const padded = padPauses(tones(2, [0, 1], [1.4, 2]), words, times);
    expect(padded.problems).toEqual([]);
    expect(padded.samples.length / RATE).toBeCloseTo(2.6, 1);
    expect(padded.times[0]).toEqual(times[0]);
    expect(padded.times[1]?.start).toBeCloseTo(2, 1);
  });

  it('refuses a pause that is too long', () => {
    const times = [
      { start: 0, end: 1 },
      { start: 3, end: 4 },
    ];
    expect(padPauses(tones(4, [0, 1], [3, 4]), words, times).problems).toEqual([
      'the pause at "One. Two." is 2.00 s, over 1.8 s',
    ]);
  });
});

describe('bestTake', () => {
  const take = (hertz: number, change: number) => ({ pitch: { hertz, change } });

  it('keeps the liveliest of those inside the pitch range', () => {
    const [calm, lively] = [take(150, 1), take(160, 2)];
    expect(bestTake([calm, lively])).toBe(lively);
    expect(bestTake([lively, calm])).toBe(lively);
  });

  it('keeps one inside the range before a livelier one outside it', () => {
    const inside = take(145, 1);
    expect(bestTake([take(161, 3), inside, take(144, 3)])).toBe(inside);
  });

  it('keeps the one closest to the range when none is inside', () => {
    const closest = take(186, 1);
    expect(bestTake([take(195, 3), closest, take(110, 2)])).toBe(closest);
  });

  it('keeps nothing when no take passed', () => {
    expect(bestTake([])).toBeUndefined();
  });
});

describe('judgeTake', () => {
  const words = ['One.', 'Two.'];
  const heard = [
    { text: 'One.', start: 0, end: 1 },
    { text: 'Two.', start: 2.2, end: 3.2 },
  ];
  /** The same two tones as the 48 kHz sound, at the rate the pitch is read at. */
  const low = (hertz: number) =>
    Int16Array.from({ length: 3.2 * 8000 }, (_, index) =>
      index < 8000 || index >= 2.2 * 8000 ? 8000 * Math.sin((2 * Math.PI * hertz * index) / 8000) : 0,
    );
  const sound = { samples: tones(3.2, [0, 1], [2.2, 3.2]), lufs: -16, peak: -3 };

  it.each([152, 190])('passes a take of %s Hz and says its pitch', (hertz) => {
    const { problems, pitch } = judgeTake({ ...sound, low: low(hertz) }, words, heard);
    expect(problems).toEqual([]);
    expect(Math.abs((pitch?.hertz ?? 0) - hertz)).toBeLessThan(6);
  });

  it('refuses a take without a readable pitch', () => {
    expect(judgeTake({ ...sound, low: new Int16Array(3.2 * 8000) }, words, heard).problems).toEqual([
      'its pitch is not readable',
    ]);
  });
});

describe('writeFlac', () => {
  it('gives ffmpeg no key', () => {
    const folder = newFolder();
    // Stands in for ffmpeg and writes down its environment.
    writeFileSync(path.join(folder, 'ffmpeg'), `#!/bin/sh\ncat > /dev/null\nenv > '${folder}/env'\n`);
    chmodSync(path.join(folder, 'ffmpeg'), 0o755);
    vi.stubEnv('PATH', `${folder}:${process.env.PATH}`);
    vi.stubEnv('ELEVENLABS_API_KEY', 'made-up');
    writeFlac(path.join(folder, 'sound.flac'), tones(1));
    vi.unstubAllEnvs();
    expect(readFileSync(path.join(folder, 'env'), 'utf8')).toContain(`PATH=${folder}`);
    expect(readFileSync(path.join(folder, 'env'), 'utf8')).not.toContain('made-up');
  });
});

describe('budgetOf', () => {
  const PRICE = creditsOf('a'.repeat(858));
  /** What such a take did cost: the voice and the speech check. */
  const COST = 1941 + 14;

  /** Buys takes until the budget refuses one or four are bought. The account shows each take `late` readings later. */
  const buy = async (limit: number, late: number, cost = COST) => {
    const said: string[] = [];
    let takes = 0;
    const service = async () => ({ character_count: 1000 + Math.max(takes - late, 0) * cost });
    const budget = budgetOf(service, limit, 1000, (text: string) => said.push(text));
    while (takes < 4 && budget.mayBuy(PRICE)) {
      takes++;
      await budget.count(PRICE);
    }
    return { takes, spent: takes * cost, said };
  };

  it.each([0, 1, 2, Number.POSITIVE_INFINITY])(
    'keeps the limit when the account shows a take %s readings late',
    async (late) => {
      expect(await buy(2000, late)).toMatchObject({ takes: 0, spent: 0 });
      expect(await buy(4500, late)).toEqual({
        takes: 2,
        spent: 3910,
        said: ['Stopped for --max-credits 4500: 2 takes bought, 4462 credits counted, the next may cost 2231'],
      });
    },
  );

  it('counts what the account shows when that is more', async () => {
    expect(await buy(9000, 0, 4000)).toMatchObject({ takes: 2, spent: 8000 });
  });

  it('stops when the used credits are not readable any more', async () => {
    const said: string[] = [];
    const budget = budgetOf(
      async () => ({}),
      12000,
      1000,
      (text: string) => said.push(text),
    );
    await budget.count(PRICE);
    expect(budget.mayBuy(PRICE)).toBe(false);
    expect(said).toEqual([
      'Stopped for --max-credits 12000: 1 takes bought, the used credits are not readable any more, the next may cost 2231',
    ]);
  });
});

describe('usecases:voice', () => {
  const usecases = newFolder();
  const opening = { say: 'This is the app.', marked: '[friendly] This is the app.' };
  const step = { say: 'We sign in.', marked: '[calm] We sign in.' };
  const closing = { say: "We're signed in.", marked: "[warm] We're signed in." };
  mkdirSync(path.join(usecases, '01-sign-in'));
  writeFileSync(path.join(usecases, '01-sign-in/01-demo.usecase.ts'), '');
  writeFileSync(
    path.join(usecases, '01-sign-in/01-demo.narration.json'),
    JSON.stringify({ opening, steps: { 'Sign in': step }, closing }),
  );
  const run = async (...args: string[]) => {
    const asked: string[] = [];
    const said: string[] = [];
    const fetch = async (address: string) => {
      asked.push(new URL(address).host);
      return new Response('', { status: 404 });
    };
    const audio = path.join(newFolder(), 'audio');
    const code = await main(['demo', '--audio', audio, ...args], {
      env: {},
      fetch,
      log: (text: string) => said.push(text),
      usecases,
    });
    return { code, asked, said };
  };

  it('prints the credits and asks the service for nothing in a dry run', async () => {
    const { code, asked, said } = await run('--dry-run');
    expect(code).toBe(0);
    expect(asked).toEqual(['github.com']);
    expect(said).toEqual([
      'demo: 2 takes, up to 260 credits each, and 2 more when none passes',
      '1 of 1 scripts have no audio: up to 520 credits, or 1040 when no first take passes',
    ]);
  });

  it('needs a limit to buy', async () => {
    await expect(run()).rejects.toThrow('(--max-credits <n> | --dry-run)');
  });

  it('stops before the first request when the estimate is over the limit', async () => {
    const { code, asked, said } = await run('--max-credits', '100');
    expect(code).toBe(1);
    expect(asked).toEqual(['github.com']);
    expect(said.at(-1)).toBe('That is over --max-credits 100. Nothing was sent.');
  });

  it('buys nothing with a limit when the used credits are not readable, and follows no redirect', async () => {
    const asked: string[] = [];
    const redirects: unknown[] = [];
    const fetch = async (address: string, init?: RequestInit) => {
      asked.push(new URL(address).pathname.replace(/.*\//, ''));
      redirects.push(init?.redirect);
      return new Response('', { status: address.startsWith('https://github.com') ? 404 : 401 });
    };
    const audio = path.join(newFolder(), 'audio');
    const options = { env: { ELEVENLABS_API_KEY: 'made-up' }, fetch, log: () => undefined, usecases };
    await expect(main(['demo', '--audio', audio, '--max-credits', '4500'], options)).rejects.toThrow(
      'The used credits are not readable, so --max-credits cannot be kept. Nothing was bought.',
    );
    expect(asked.slice(1)).toEqual(['subscription']);
    // The key would go along to another address.
    expect(redirects.slice(1)).toEqual(['error']);
  });
});
