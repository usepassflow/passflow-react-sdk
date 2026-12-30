// @vitest-environment node
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { main } from './voice.mjs';

const release = 'https://github.com/usepassflow/passflow-react-sdk/releases/download/narration-audio/';
const service = 'https://api.elevenlabs.io/v1/';
const subscription = `${service}user/subscription`;
const dummyKey = `sk_${'0123456789abcdef'.repeat(3)}`;
const allowance = ['--max-credits', '100000'];

function script(topic = 'notes') {
  const say = `Open your team ${topic} now.`;
  return {
    opening: { say: 'Welcome to Acme.', marked: '[calm] Welcome to Acme.' },
    steps: { Read: { say, marked: `[warm] ${say}`, at: 'open' } },
    closing: { say: 'All done.', marked: '[warm] All done.' },
  };
}

// Media is opaque at this boundary. No test returns a completed take for judging.
const sound = new Uint8Array([0x66, 0x4c, 0x61, 0x43, 0, 0xff, 0x80]);
const times = 'Welcome to Acme. Open your team notes now. All done.'.split(' ').map((word, i) => ({
  word,
  start: i + 0.2,
  end: i + 0.6,
}));

function released(url: string) {
  return url.endsWith('.flac') ? new Response(sound) : Response.json(times);
}

function miss() {
  return new Response(null, { status: 404 });
}

type Options = { key?: string; reply?: (url: string) => Response };

function workspace() {
  const root = mkdtempSync(join(tmpdir(), 'voice-blind-'));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const audio = join(root, 'audio');
  const usecases = join(root, 'usecases');
  const section = join(usecases, '01-portal');
  mkdirSync(section, { recursive: true });
  mkdirSync(audio);

  function add(stem: string, story?: ReturnType<typeof script>) {
    writeFileSync(join(section, `${stem}.usecase.ts`), '');
    if (story) writeFileSync(join(section, `${stem}.narration.json`), JSON.stringify(story));
  }

  add('01-notes', script());

  async function run(args: string[], { key, reply = miss }: Options = {}) {
    const lines: string[] = [];
    const requests: Request[] = [];
    let beforeService: string | undefined;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const request = new Request(input, init);
      requests.push(request);
      if (request.url.startsWith(service)) beforeService ??= lines.join('\n');
      return reply(request.url);
    };

    let code: number;
    try {
      code = await main([...args, '--audio', audio], {
        env: key === undefined ? {} : { ELEVENLABS_API_KEY: key },
        fetch,
        log: (line: string) => lines.push(line),
        usecases,
      });
    } catch (error) {
      // The contract also permits rejecting with the diagnostic instead of returning 1.
      code = 1;
      lines.push(error instanceof Error ? error.message : String(error));
    }

    // Check the public HTTP and output boundaries on every path, including errors.
    const output = lines.join('\n');
    expect(output).not.toContain(dummyKey);
    for (const request of requests) {
      expect(request.url).not.toContain(dummyKey);
      expect(await request.clone().text()).not.toContain(dummyKey);
      request.headers.forEach((value, name) => {
        if (name !== 'xi-api-key') expect(value).not.toContain(dummyKey);
      });
      if (request.url.startsWith(release)) {
        expect(request.method).toBe('GET');
        expect(request.url.slice(release.length)).toMatch(/^[a-f0-9]{64}\.(flac|json)$/i);
        expect(request.headers.has('xi-api-key')).toBe(false);
        expect(request.headers.has('authorization')).toBe(false);
      } else {
        expect(request.url.startsWith(service)).toBe(true);
        expect(key).toBe(dummyKey);
        expect(request.headers.get('xi-api-key')).toBe(dummyKey);
      }
    }
    const paid = requests.filter((request) => request.url.startsWith(service));
    return { code, output, requests, paid, beforeService };
  }

  return { add, audio, run, section };
}

// Learn the identifier from the public release address, not from a guessed hash algorithm.
function singleHash(requests: Request[]) {
  const hashes = requests.map((request) => request.url.slice(release.length).split('.')[0]);
  expect(new Set(hashes).size).toBe(1);
  const hash = hashes[0] ?? '';
  expect(hash).toMatch(/^[a-f0-9]{64}$/i);
  return hash;
}

function price(output: string, id = 'notes') {
  const row = new RegExp(`${id}: 2 takes, up to ([0-9]+) credits each, and 2 more when none passes`);
  expect(output).toMatch(row);
  const credits = Number(output.match(row)?.[1]);
  expect(credits).toBeGreaterThan(0);
  return credits;
}

describe('validate the entire command before spending', () => {
  it.each([
    { issue: 'no use case is named', args: ['--dry-run'] },
    { issue: 'a flag is unknown', args: ['notes', '--dry-run', '--unknown'] },
    { issue: 'neither --max-credits nor --dry-run is set', args: ['notes'] },
  ])('shows usage without contacting ElevenLabs when $issue', async ({ args }) => {
    const { run } = workspace();
    const result = await run(args, { key: dummyKey });

    expect(result.code).toBe(1);
    expect(result.output).toMatch(/usage|usecases:voice/i);
    expect(result.output).toContain('--max-credits');
    expect(result.paid).toHaveLength(0);
  });

  it('an orphan script does not make the second id a use case', async () => {
    const { run, section } = workspace();
    writeFileSync(join(section, '02-unknown.narration.json'), JSON.stringify(script('messages')));

    const result = await run(['notes', 'unknown', ...allowance], { key: dummyKey });

    expect(result.code).toBe(1);
    expect(result.output).toContain('No use case has the id unknown');
    expect(result.requests).toHaveLength(0);
  });

  it('names a use case with no neighboring script and makes no request', async () => {
    const { add, run } = workspace();
    add('02-inbox');

    const result = await run(['inbox', '--dry-run']);

    expect(result.code).toBe(1);
    expect(result.output).toContain('inbox: no script');
    expect(result.requests).toHaveLength(0);
  });

  it('reports insufficient typing time before requesting audio', async () => {
    const { add, run } = workspace();
    const story = script();
    story.opening = { say: 'Welcome to Acme Portal.', marked: '[calm] Welcome to Acme Portal.' };
    const say = 'Enter your email and then choose continue below.';
    story.steps.Read = { say, marked: `[warm] ${say}`, at: 'continue' };
    add('01-notes', story);

    const result = await run(['notes', ...allowance], { key: dummyKey });

    expect(result.code).toBe(1);
    expect(result.output).toContain('notes: the script is wrong:');
    expect(result.output).toContain('step "Read": "continue" comes after 6 words, and the typing before it needs 7');
    expect(result.requests).toHaveLength(0);
  });

  it('previews two release misses without a key and totals both rounds', async () => {
    const { add, run } = workspace();
    add('02-inbox', script('messages'));

    const result = await run(['notes', 'inbox', '--dry-run']);

    expect(result.code).toBe(0);
    expect(result.paid).toHaveLength(0);
    const notes = price(result.output);
    const inbox = price(result.output, 'inbox');
    expect(inbox).toBeGreaterThan(notes); // Only the spoken topic changes, from "notes" to "messages".
    const perRound = notes + inbox;
    expect(result.output).toContain(
      `2 of 2 scripts have no audio: up to ${2 * perRound} credits, or ${4 * perRound} when no first take passes`,
    );
  });
});

describe('release and local audio', () => {
  it('ignores anchors and approved case/marks in the hash but includes marked text', async () => {
    const { add, run } = workspace();
    const story = script();
    async function hash() {
      add('01-notes', story);
      const preview = await run(['notes', '--dry-run']);
      expect(preview.code).toBe(0);
      return singleHash(preview.requests);
    }

    const original = await hash();
    story.steps.Read.at = 'team';
    expect(await hash()).toBe(original);
    story.steps.Read.say = 'Open your TEAM notes now!';
    expect(await hash()).toBe(original);
    story.steps.Read.marked = '[bright] Open your team notes now.';
    expect(await hash()).not.toBe(original);
  });

  it('downloads both files anonymously and reuses them offline without a key', async () => {
    const { audio, run } = workspace();
    const first = await run(['notes', ...allowance], { reply: released });

    expect(first.code).toBe(0);
    expect(first.paid).toHaveLength(0);
    const hash = singleHash(first.requests);
    expect(first.requests.map((request) => request.url)).toEqual(
      expect.arrayContaining([`${release}${hash}.flac`, `${release}${hash}.json`]),
    );
    expect(readFileSync(join(audio, `${hash}.flac`))).toEqual(Buffer.from(sound));
    expect(JSON.parse(readFileSync(join(audio, `${hash}.json`), 'utf8'))).toEqual(times);

    const again = await run(['notes', ...allowance]);
    expect(again.code).toBe(0);
    expect(again.requests).toHaveLength(0);
  });

  it('fails with the release URL and status instead of buying on a 503', async () => {
    const { run } = workspace();
    const result = await run(['notes', ...allowance], {
      key: dummyKey,
      reply: () => new Response('unavailable', { status: 503 }),
    });

    expect(result.code).toBe(1);
    expect(result.output).toContain('503');
    expect(result.requests.some((request) => result.output.includes(request.url))).toBe(true);
    expect(result.paid).toHaveLength(0);
  });

  it('quotes only the missing script when one of two has local audio', async () => {
    const { add, run } = workspace();
    const saved = await run(['notes', ...allowance], { reply: released });
    expect(saved.code).toBe(0);
    const cached = singleHash(saved.requests);
    add('02-inbox', script('messages'));

    const result = await run(['notes', 'inbox', '--dry-run']);

    expect(result.code).toBe(0);
    expect(singleHash(result.requests)).not.toBe(cached);
    expect(result.output).not.toMatch(/notes: \d+ takes/);
    const cost = price(result.output, 'inbox');
    expect(result.output).toContain(
      `1 of 2 scripts have no audio: up to ${2 * cost} credits, or ${4 * cost} when no first take passes`,
    );
  });

  it('sound alone is not a complete local recording', async () => {
    const { audio, run } = workspace();
    const preview = await run(['notes', '--dry-run']);
    const hash = singleHash(preview.requests);
    writeFileSync(join(audio, `${hash}.flac`), sound);

    const result = await run(['notes', '--dry-run']);

    expect(result.code).toBe(0);
    expect(singleHash(result.requests)).toBe(hash);
    expect(result.output).toContain('1 of 1 scripts have no audio:');
    expect(price(result.output)).toBe(price(preview.output));
  });
});

describe('credit limits and first purchase', () => {
  it('removes stored initial and fallback takes from their respective estimates', async () => {
    const { audio, run } = workspace();
    const initial = await run(['notes', '--dry-run']);
    const cost = price(initial.output);
    const folder = join(audio, 'takes', singleHash(initial.requests));
    mkdirSync(folder, { recursive: true });
    const recognized = times.map(({ word, start, end }) => ({ text: word, start, end, type: 'word' }));
    for (const n of [1, 3, 4]) {
      writeFileSync(join(folder, `take-${n}.mp3`), 'ID3-sample');
      writeFileSync(join(folder, `take-${n}.json`), JSON.stringify(recognized));
    }

    const result = await run(['notes', '--dry-run']);

    expect(result.code).toBe(0);
    expect(result.output).toContain(`notes: 1 takes, up to ${cost} credits each, and 0 more when none passes`);
    expect(result.output).toContain(
      `1 of 1 scripts have no audio: up to ${cost} credits, or ${cost} when no first take passes`,
    );
  });

  it('rejects one credit below the combined initial cost before any paid request', async () => {
    const { add, run } = workspace();
    add('02-inbox', script('messages'));
    const preview = await run(['notes', 'inbox', '--dry-run']);
    const limit = 2 * (price(preview.output) + price(preview.output, 'inbox')) - 1;

    const result = await run(['notes', 'inbox', '--max-credits', String(limit)], { key: dummyKey });

    expect(result.code).toBe(1);
    expect(result.output).toContain(`That is over --max-credits ${limit}. Nothing was sent.`);
    expect(result.paid).toHaveLength(0);
  });

  it.each([
    { issue: 'absent', options: {} },
    { issue: 'blank', options: { key: '   ' } },
  ])('refuses to contact ElevenLabs when the key is $issue', async ({ options }) => {
    const { run } = workspace();
    const result = await run(['notes', ...allowance], options);

    expect(result.code).toBe(1);
    expect(result.output).toContain('ELEVENLABS_API_KEY is not set, or is no key');
    expect(result.paid).toHaveLength(0);
  });

  it('stops before synthesis if the starting account count is unreadable', async () => {
    const { run } = workspace();
    const result = await run(['notes', ...allowance], {
      key: dummyKey,
      reply: (url) => (url === subscription ? Response.json({}) : miss()),
    });

    expect(result.code).toBe(1);
    expect(result.paid.map((request) => [request.method, request.url])).toEqual([['GET', subscription]]);
    expect(result.output).toContain('The used credits are not readable, so --max-credits cannot be kept. Nothing was bought.');
  });

  it('quotes before service use, allows the exact limit and redacts a rejected synthesis', async () => {
    const { run } = workspace();
    const preview = await run(['notes', '--dry-run']);
    const limit = 2 * price(preview.output);

    const result = await run(['notes', '--max-credits', String(limit)], {
      key: dummyKey,
      reply: (url) => {
        if (url === subscription) return Response.json({ character_count: 50000 });
        if (url.startsWith(service)) return new Response(`refused ${dummyKey} and ${dummyKey}`, { status: 429 });
        return miss();
      },
    });

    expect(result.code).toBe(1);
    expect(result.paid[0]).toMatchObject({ method: 'GET', url: subscription });
    const posts = result.paid.filter((request) => request.method === 'POST');
    expect(posts).toHaveLength(1);
    const [synthesis] = posts;
    expect(synthesis.url.slice(service.length)).toMatch(
      /^text-to-speech\/[^/]+\/with-timestamps\?output_format=mp3_44100_192$/,
    );
    const body = await synthesis.json();
    expect(body).toMatchObject({
      model_id: expect.any(String),
      voice_settings: expect.any(Object),
      text: expect.stringMatching(
        /\[calm\]\s+Welcome to Acme\.[\s\S]*\[warm\]\s+Open your team notes now\.[\s\S]*\[warm\]\s+All done\./,
      ),
    });
    // 2.3 + 330/1100 = 13/5 credits per character, rounded once per take.
    const cost = Math.ceil((13 * body.text.length) / 5);
    expect(limit).toBe(2 * cost);
    expect(result.beforeService).toContain(`notes: 2 takes, up to ${cost} credits each, and 2 more when none passes`);
    expect(result.beforeService).toContain(
      `1 of 1 scripts have no audio: up to ${2 * cost} credits, or ${4 * cost} when no first take passes`,
    );
    expect(result.output).toContain('ElevenLabs answered ');
    expect(result.output).toContain('/text-to-speech/');
    expect(result.output).toContain('with 429: refused … and …');
  });

  it('posts the synthesized file as a form and stops on recognition failure', async () => {
    const { run } = workspace();
    const sample = 'ID3-test-only';
    const result = await run(['notes', ...allowance], {
      key: dummyKey,
      reply: (url) => {
        if (url === subscription) return Response.json({ character_count: 100 });
        if (url.startsWith(`${service}text-to-speech/`)) {
          return Response.json({ audio_base64: Buffer.from(sample).toString('base64') });
        }
        if (url === `${service}speech-to-text`) return new Response('try later', { status: 503 });
        return miss();
      },
    });

    expect(result.code).toBe(1);
    const posts = result.paid.filter((request) => request.method === 'POST');
    expect(posts).toHaveLength(2);
    const [synthesis, recognition] = posts;
    expect(synthesis.url).toContain('/text-to-speech/');
    expect(recognition.url).toBe(`${service}speech-to-text`);
    const form = await recognition.formData();
    const files: Blob[] = [];
    for (const [, value] of form) if (typeof value !== 'string') files.push(value);
    expect(files).toHaveLength(1);
    expect(await files[0].text()).toBe(sample);
    expect(result.output).toContain('ElevenLabs answered ');
    expect(result.output).toContain('/speech-to-text');
    expect(result.output).toContain('with 503: try later');
  });
});
