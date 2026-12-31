// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  audioKey,
  checkNarration,
  compareWords,
  cues,
  downloadAudio,
  hasAudio,
  missingAudio,
  movesOf,
  type Narration,
  spokenText,
  timedWords,
  VOICE,
} from './narration';

const line = (say: string, marked = `[friendly] ${say}`) => ({ say, marked });
const script = (step = line('Then we click Sign In.')): Narration => ({
  opening: line('In this video we sign in.'),
  steps: { 'Sign in': step },
  closing: line("And we're signed in."),
});
const heard = (text: string) => text.split(' ').map((word, index) => ({ text: word, start: index, end: index + 0.5 }));
const words = (text: string) => text.split(' ');

const typed = (keys: number) => ({ keys, delay: 45 });

describe('movesOf', () => {
  it('keeps the usual typing speed when there is time', () => {
    expect(movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [18])).toEqual({
      early: 0,
      moves: [{ delay: 45 }, { delay: 45 }, { at: 18 }],
    });
  });

  it('types faster when the word comes early', () => {
    const { early, moves } = movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [14]);
    const [email, password, button] = moves;
    expect(early).toBe(0);
    expect(email?.delay).toBeGreaterThanOrEqual(20);
    expect(email?.delay).toBeLessThan(45);
    expect(password?.delay).toBe(email?.delay);
    expect(button?.at).toBe(14);
  });

  it('starts before the line by the time that is missing, up to half a second', () => {
    const needed = movesOf('Sign in', [typed(19), typed(18), {}], 10, [13.251]);
    expect(needed.early).toBeCloseTo(0.3, 5);
    expect(needed.moves[0]?.delay).toBeCloseTo(20, 5);
    expect(needed.moves[2]?.at).toBe(13.251);
    expect(() => movesOf('Sign in', [typed(19), typed(18), {}], 10, [12.951])).toThrow(
      'needs 3.6 s and has 3.5 s; move its word',
    );
  });

  it('names the step and the seconds when the typing does not fit', () => {
    expect(() => movesOf('2fa: step "Sign in"', [typed(19), typed(18), {}], 10, [12])).toThrow(
      /^2fa: step "Sign in": the typing before click 1 needs 3\.6 s and has 2\.5 s/,
    );
  });

  it('gives each word its click, in order, and holds no other', () => {
    expect(movesOf('Choose', [{}, typed(6), {}, {}], 0, [4, 9]).moves.map(({ at }) => at)).toEqual([
      4,
      undefined,
      9,
      undefined,
    ]);
  });

  it('names the typed fields of a step without a click', () => {
    expect(movesOf('Type the code', [{ keys: 6, delay: 120 }], 20, [28]).moves).toEqual([{ at: 28, delay: 120 }]);
  });

  it('refuses more words than clicks', () => {
    expect(() => movesOf('2fa: step "Sign in"', [typed(19), {}], 10, [18, 20])).toThrow(
      '"at" names 2 clicks and the step has 1',
    );
  });
});

describe('spokenText', () => {
  it('has a pause after each sentence and line, and spells the letters the voice would lose', () => {
    const text = spokenText(script(line('Use the SDK. It is an SPA.', '[calm] Use the SDK... now! [excited] It is an SPA.')));
    expect(text.split(VOICE.pauseTag)).toEqual([
      '[friendly] In this video we sign in.',
      '[calm] Use the ess-dee-kay... now!',
      '[excited] It is an S. P. A.',
      "[friendly] And we're signed in.",
    ]);
  });
});

describe('audioKey', () => {
  it('changes with the marked text only', () => {
    const key = audioKey(script());
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(audioKey(script({ ...line('Then we click Sign In.'), at: 'click' }))).toBe(key);
    expect(audioKey(script(line('Then we click Sign In.', '[friendly] Then we CLICK Sign In.')))).not.toBe(key);
  });

  it.each(['id', 'model', 'format', 'pauseTag'] as const)('changes with the %s of the voice', (name) => {
    const [key, before] = [audioKey(script()), VOICE[name]];
    VOICE[name] = 'other';
    expect(audioKey(script())).not.toBe(key);
    VOICE[name] = before;
  });
});

describe('compareWords', () => {
  it('times each word and joins what is heard in parts', () => {
    const { differences, times } = compareWords(words('Two-factor sign-in at example.com, with six digits.'), [
      ...heard('two factor sign in at example dot com with 6 digits'),
    ]);
    expect(differences).toEqual([]);
    expect(times.map(({ start }) => start)).toEqual([0, 2, 4, 5, 8, 9, 10]);
  });

  it('names what was not said, what was added and every sound', () => {
    const laugh = { text: '(laughs)', start: 9, end: 9.5, type: 'audio_event' };
    expect(compareWords(words('We click Sign In.'), [...heard('We just Sign In'), laugh]).differences).toEqual([
      'a sound at 9.0 s: (laughs)',
      '"click" was not said',
      '"just" at 1.0 s is not in the script',
    ]);
  });
});

describe('timedWords', () => {
  const stored = (text: string) => words(text).map((word, index) => ({ word, start: index, end: index + 0.5 }));

  it('takes the words from the script and the times from the audio', () => {
    expect(timedWords('demo', [line('We click'), line('Sign In.')], stored('we click, sign in'))).toEqual(
      stored('We click Sign In.'),
    );
  });

  it('names the flow and both words when the audio has another word', () => {
    expect(() => timedWords('demo', [line('We click Sign In.')], stored('We press Sign In.'))).toThrow(
      'demo: the script has "click" where the stored audio has "press"',
    );
  });
});

describe('checkNarration', () => {
  it('accepts a good script', () => {
    const step = line('We click SHA-256 now.', '[calm, warm] We CLICK SHA-256 now!');
    expect(checkNarration(script(step), ['Sign in'])).toEqual([]);
  });

  it('accepts the example of the README', () => {
    const [, example = ''] = /```json\n([^`]*)```/.exec(readFileSync(path.join(__dirname, '../README.md'), 'utf8')) ?? [];
    expect(checkNarration(JSON.parse(example))).toEqual([]);
  });

  it('refuses a voice that is too lively or too calm', () => {
    const problem = (percent: string) => [`${percent} % of the words have a calm direction, and the voice needs 27 to 31 %`];
    expect(checkNarration(script(line('We click it.', '[calm] We click it.')))).toEqual(problem('23.1'));
    const long = line('We click it. Now we wait.', '[calm] We click it. [relaxed, clear] Now we wait.');
    expect(checkNarration(script(long))).toEqual(problem('37.5'));
  });

  it.each([
    [
      'We enter the email and the password, and then we click Sign In.',
      '"click" comes after 10 words, and the typing before it needs 13',
    ],
    ['We type the code and click Verify.', '"click" comes after 5 words, and the typing before it needs 7'],
  ])('refuses %s, which is too short for the typing', (say, problem) => {
    expect(checkNarration(script({ ...line(say), at: 'click' }))).toEqual([`step "Sign in": ${problem}`]);
  });

  it('refuses too many words before the first action, unless the script says why', () => {
    const step = line(
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen.',
    );
    const calm = '27 to 31 %';
    const other = line('We wait.');
    const long = { ...script(step), steps: { Wait: step, Look: other, Click: { ...line('We click it.'), at: 'click' } } };
    const [pace, tone, ...more] = checkNarration(long);
    expect(pace).toBe('26 words come before the first action, and at most 25 may');
    expect(tone).toContain(calm);
    expect(more).toEqual([]);
    expect(checkNarration({ ...long, still: 'The page has much to read.' })).toEqual([tone]);
    expect(checkNarration({ ...long, still: ' ' })).toEqual([pace, tone]);
    expect(checkNarration({ ...long, steps: { Wait: step, Click: { ...line('We click it.'), at: 'click' } } })).toEqual([
      expect.stringContaining(calm),
    ]);
    // Without an action the whole script but its closing is standing time.
    expect(checkNarration({ ...long, steps: { Wait: step, Look: other } })[0]).toBe(pace);
  });

  it('names the clicked word without the marks around it', () => {
    expect(checkNarration(script({ ...line('We type the code and continue.'), at: 'continue' }))).toEqual([
      'step "Sign in": "continue" comes after 5 words, and the typing before it needs 7',
    ]);
  });

  it('asks for no words when nothing is typed before the click', () => {
    expect(checkNarration(script({ ...line('We click it now.', '[calm] We click it now.'), at: 'click' }))).toEqual([]);
    expect(checkNarration(script({ ...line('We type it now.', '[calm] We type it now.'), at: 'type' }))).toEqual([]);
  });

  it.each([
    ['We click.', 'We click.', '"marked" does not start with a direction'],
    ['We click.', '[happy] We click.', '"[happy]" makes the voice laugh'],
    ['We click it.', '[calm] We click [excited] it.', '"[excited]" is not at the start of a sentence'],
    ['We click.', '[calm] We press.', 'the words of "marked" are not those of "say"'],
    ['See ABC-123.', '[calm] See ABC-123.', '"say" has a ticket id'],
    ['Pay $5.', '[calm] Pay $5.', '"say" has a price'],
    ['Write to a@b.io.', '[calm] Write to a@b.io.', '"say" has an email address outside example.com'],
  ])('refuses %s with %s', (say, marked, problem) => {
    expect(checkNarration(script({ say, marked }), ['Sign in'])).toEqual([`step "Sign in": ${problem}`]);
  });

  it('refuses other steps than those of the use case', () => {
    expect(checkNarration(script(), ['Open', 'Sign in'])).toEqual([
      'its steps are not those of the use case, in order: "Open", "Sign in"',
    ]);
  });
});

describe('the store', () => {
  const temporary = mkdtempSync(path.join(tmpdir(), 'audio-'));
  const folder = () => mkdtempSync(path.join(temporary, 'store-'));
  afterAll(() => rmSync(temporary, { recursive: true }));

  it('gives both files of a script', async () => {
    const [asked, to] = [[] as string[], folder()];
    await downloadAudio([script()], to, async (address) => {
      asked.push(String(address));
      return new Response('sound');
    });
    const store = 'https://github.com/usepassflow/passflow-react-sdk/releases/download/narration-audio';
    expect(asked).toEqual([`${store}/${audioKey(script())}.flac`, `${store}/${audioKey(script())}.json`]);
    expect(hasAudio(script(), to)).toBe(true);
  });

  it('leaves out what the store does not have, and stops at any other answer', async () => {
    const to = folder();
    await downloadAudio([script()], to, async () => new Response('', { status: 404 }));
    expect(hasAudio(script(), to)).toBe(false);
    await expect(downloadAudio([script()], to, async () => new Response('', { status: 503 }))).rejects.toThrow('answered 503');
  });

  it('names each flow without a script', () => {
    expect(missingAudio([{ id: 'signin', file: '/none/01-signin.usecase.ts' }], folder())).toEqual(['signin: no script']);
  });
});

describe('cues', () => {
  /** The captions of one line, without their line breaks. */
  const captions = (say: string) => {
    const own = say.split(' ').map((word, index) => ({ word, start: index, end: index + 1 }));
    return cues([{ say, words: own, start: 0, end: own.length, namedAt: [] }]).map(({ text }) => text.replace('\n', ' '));
  };

  it.each([
    [
      'at the last comma that leaves two captions',
      "The password is correct, but we're not signed in yet, | because Passflow asks us for the code.",
    ],
    [
      'at a comma, not at a joining word after it',
      'Our user already has an authenticator app set up, so they need two things to sign in, | a password and a code.',
    ],
    [
      'before a joining word',
      'The administrator of the organization opens the settings page of the app | and turns on the second factor.',
    ],
    [
      'where it is full, with three words left',
      'The administrator of the organization opens the long settings page of the app | for everyone there.',
    ],
  ])('cuts a sentence %s', (_, say) => {
    expect(captions(say.replace(' | ', ' '))).toEqual(say.split(' | '));
  });

  it('keeps short sentences together', () => {
    expect(captions('We wait. This is the sign-in page.')).toEqual(['We wait. This is the sign-in page.']);
  });

  it('keeps a caption until the next line when the step after it starts before its line', () => {
    const slot = (word: string, start: number, end: number, at = start) => ({
      say: word,
      words: [{ word, start: at, end: at + 1 }],
      start,
      end,
      namedAt: [],
    });
    expect(cues([slot('One.', 0, 2.7), slot('Two.', 2.7, 6, 3)])).toEqual([
      { start: 0, end: 3, text: 'One.' },
      { start: 3, end: 6, text: 'Two.' },
    ]);
  });
});
