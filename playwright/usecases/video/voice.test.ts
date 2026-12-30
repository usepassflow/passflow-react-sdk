// @vitest-environment node
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { padPauses, RATE } from './take.mjs';
import { budgetOf, creditsOf, main } from './voice.mjs';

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

describe('budgetOf', () => {
  const MINUTES = 0.75;

  /** Buys takes of 858 characters until the budget refuses one or four are bought. The account shows `readings`. */
  const buy = async (readings: (number | undefined)[], limit = 4500) => {
    const said: string[] = [];
    const service = async () => ({ character_count: readings.shift() });
    const budget = budgetOf(service, limit, 1000, (text: string) => said.push(text));
    let takes = 0;
    while (takes < 4 && budget.mayBuy()) {
      takes++;
      await budget.count(858, MINUTES);
    }
    return { takes, said };
  };

  it('buys four takes when the speech check is cheap', async () => {
    expect(await buy([1890, 2780, 3670, 4560])).toEqual({ takes: 4, said: [] });
  });

  it('refuses the take that could pass the limit', async () => {
    expect(await buy([2106, 3212, 4318, 5424])).toEqual({ takes: 4, said: [] });
    expect(await buy([2106, 3212, 4318], 4400)).toEqual({
      takes: 3,
      said: ['Stopped for --max-credits 4400: 3318 credits used, 3 takes bought'],
    });
  });

  it('counts a take at the highest price while the account does not show it in full', async () => {
    const stopped = ['Stopped for --max-credits 3000: 2212 credits used, 2 takes bought'];
    expect(await buy([1000, 1000], 3000)).toEqual({ takes: 2, said: stopped });
    expect(await buy([1858, 2716], 3000)).toEqual({ takes: 2, said: stopped });
  });

  it('stops when the used credits are not readable any more', async () => {
    expect(await buy([1890, undefined])).toEqual({
      takes: 2,
      said: ['Stopped, the used credits are not readable any more: about 1996 credits used, 2 takes bought'],
    });
  });
});

describe('usecases:voice', () => {
  const usecases = mkdtempSync(path.join(tmpdir(), 'usecases-'));
  const line = { say: 'We sign in.', marked: '[calm] We sign in.' };
  mkdirSync(path.join(usecases, '01-sign-in'));
  writeFileSync(path.join(usecases, '01-sign-in/01-demo.usecase.ts'), '');
  writeFileSync(
    path.join(usecases, '01-sign-in/01-demo.narration.json'),
    JSON.stringify({ opening: line, steps: { 'Sign in': line }, closing: line }),
  );
  const run = async (...args: string[]) => {
    const asked: string[] = [];
    const said: string[] = [];
    const fetch = async (address: string) => {
      asked.push(new URL(address).host);
      return new Response('', { status: 404 });
    };
    const audio = path.join(mkdtempSync(path.join(tmpdir(), 'audio-')), 'audio');
    const code = await main(['demo', '--audio', audio, ...args], {
      env: {},
      fetch,
      log: (text: string) => said.push(text),
      usecases,
    });
    return { code, asked, said };
  };

  it('counts the text and the speech checks of all takes', () => {
    expect(creditsOf('a'.repeat(800), 4)).toEqual({ text: 3200, checks: 168 });
  });

  it('prints the credits and asks the service for nothing in a dry run', async () => {
    const { code, asked, said } = await run('--dry-run');
    expect(code).toBe(0);
    expect(asked).toEqual(['github.com']);
    expect(said).toEqual([
      'demo: 4 takes, 344 credits for the text and about 19 for the speech checks',
      '1 of 1 scripts have no audio: about 363 credits',
    ]);
  });

  it('stops before the first request when the estimate is over the limit', async () => {
    const { code, asked, said } = await run('--max-credits', '100');
    expect(code).toBe(1);
    expect(asked).toEqual(['github.com']);
    expect(said.at(-1)).toBe('That is over --max-credits 100. Nothing was sent.');
  });

  it('buys nothing with a limit when the used credits are not readable', async () => {
    const asked: string[] = [];
    const fetch = async (address: string) => {
      asked.push(new URL(address).pathname.replace(/.*\//, ''));
      return new Response('', { status: address.startsWith('https://github.com') ? 404 : 401 });
    };
    const audio = path.join(mkdtempSync(path.join(tmpdir(), 'audio-')), 'audio');
    const options = { env: { ELEVENLABS_API_KEY: 'made-up' }, fetch, log: () => undefined, usecases };
    await expect(main(['demo', '--audio', audio, '--max-credits', '4500'], options)).rejects.toThrow(
      'The used credits are not readable, so --max-credits cannot be kept. Nothing was bought.',
    );
    expect(asked.slice(1)).toEqual(['subscription']);
  });
});
