import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** `say` is the caption. `marked` is the same words with [directions] for the voice. */
export type Line = {
  say: string;
  marked: string;
  /**
   * The words of `say` that name, in order, the step's clicks on buttons and links, or its typed fields when it clicks
   * none. Each falls on its word. What has no word is not held.
   */
  at?: string | string[];
};

/** The script of one video: <nn>-<id>.narration.json beside the use case. The keys of `steps` are the step titles. */
export type Narration = {
  opening: Line;
  steps: Record<string, Line>;
  closing: Line;
  /** Why the picture may stand still for longer than usual at the start. */
  still?: string;
};

/** One spoken word of `say`, in seconds. */
export type Word = { word: string; start: number; end: number };

/** The part of the video that belongs to one line, in seconds from the start of the video. */
export type Slot = { say: string; words: Word[]; start: number; end: number; namedAt: number[] };

export type Cue = { start: number; end: number; text: string };

export type Flow = { id: string; file: string };

/** How the voice is made. Part of the audio key, so any change of it asks for new audio. */
export const VOICE = {
  id: 'BHr135B5EUBtaWheVj8S',
  model: 'eleven_v4',
  format: 'mp3_44100_192',
  settings: { stability: 0.35, similarity_boost: 0.75 },
  pauseTag: '\n\n[long pause]\n\n',
  /** The pause after a sentence, in seconds. It is where the sound is under `quiet` dB. Silence is added under `silent` dB. */
  pause: { shortest: 1, longest: 1.8, quiet: -45, silent: -60 },
};

/** Where the audio is kept: the files of a release, which anyone can read. */
const STORE = 'https://github.com/usepassflow/passflow-react-sdk/releases/download/narration-audio';

const WORDS_PER_SECOND = 2.5;
const SHORTEST_LINE = 3;
const PAUSE = 1;
const CUE_LINE = 44;

const FORBIDDEN: [pattern: RegExp, what: string][] = [
  [/[\w.+-]+@(?!example\.com\b)[\w-]+(\.[\w-]+)+/i, 'an email address outside example.com'],
  [/\beyJ[\w-]+|\b(sk|pk)_(live|test)_/, 'a token'],
  [/\b(?!(?:SHA|AES|ISO|RFC|UTF)-)[A-Z]{2,}-\d{2,}\b/, 'a ticket id'],
  [/[$€£]\s?\d/, 'a price'],
  [/\bv\d+\b|\b\d+\.\d+/i, 'a version number'],
];

export const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
const withoutMarks = (word: string) => word.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
const bare = (word: string) => withoutMarks(word).toLowerCase();
/** The places in `say` of the words of `at`, each after the one before. A word that is not there has the place -1. */
const placesOf = ({ say, at = [] }: { say: string; at?: string | string[] }): number[] => {
  let after = 0;
  return [at].flat().map((name) => {
    const place = wordsOf(say).findIndex((word, index) => index >= after && bare(name) !== '' && bare(word) === bare(name));
    after = place + 1;
    return place;
  });
};

/** The lines of a script in the order the voice says them. */
export const linesOf = (script: Narration): Line[] => [script.opening, ...Object.values(script.steps), script.closing];

const LETTERS: Record<string, string> = {
  2: 'two',
  A: 'ay',
  B: 'bee',
  C: 'see',
  D: 'dee',
  E: 'ee',
  F: 'eff',
  G: 'jee',
  H: 'aitch',
  I: 'eye',
  J: 'jay',
  K: 'kay',
  L: 'ell',
  M: 'em',
  N: 'en',
  O: 'oh',
  P: 'pee',
  Q: 'cue',
  R: 'are',
  S: 'ess',
  T: 'tee',
  U: 'you',
  V: 'vee',
  W: 'double-you',
  X: 'ex',
  Y: 'why',
  Z: 'zee',
};
/** Written as they are, the voice loses a letter of these. */
const SPELLED = /\b(2FA|API|HTTPS?|ID|IETF|JWT|MCP|QR|RFC|SDK|URI|URL)(s?)\b/g;
/** Spelled out, the voice says these wrong. It says them right as single letters. */
const LETTERED = /\b(AI|SPA)\b\.?/g;

/** The text as the voice reads it. */
const sayAs = (text: string) =>
  text
    .replace(SPELLED, (_, letters: string, plural: string) => [...letters].map((letter) => LETTERS[letter]).join('-') + plural)
    .replace(LETTERED, (letters) => [...letters.replace('.', '')].map((letter) => `${letter}.`).join(' '));

/** The start of the next sentence, or of the direction before it. Three dots end no sentence. */
const NEXT_SENTENCE = /(?<=(?<!\.\.)[.!?])\s+(?=["'(]?[A-Z0-9]|\[)/;

/** The whole script as it is sent to the voice, with a pause after each sentence. */
export const spokenText = (script: Narration): string =>
  linesOf(script)
    .flatMap(({ marked }) => marked.trim().split(NEXT_SENTENCE).map(sayAs))
    .join(VOICE.pauseTag);

const UNITS = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const inDigits = (word: string) => {
  const value = UNITS.includes(word) ? UNITS.indexOf(word) : TENS.includes(word) ? (TENS.indexOf(word) + 2) * 10 : word;
  return String(value);
};

/** The parts of a word that count in a comparison: "two-factor" is "2" and "factor", "example.com" is said with its dot. */
const partsOf = (word: string): string[] =>
  word
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/([a-z0-9]{2})\.(?=[a-z0-9]{2})/g, '$1 dot ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .map(inDigits);

/** What the speech recognition heard. The type of a sound such as a laugh is "audio_event". */
export type Heard = { text: string; start: number; end: number; type?: string };

/**
 * Compares the words of a script with those that were heard, both ways, and gives the time of each word of the script.
 * A compound word may be heard in any number of parts, and a small number in digits.
 */
export function compareWords(words: readonly string[], heard: readonly Heard[]) {
  const wanted = words.flatMap((word, index) => partsOf(word).map((part) => ({ part, index })));
  const said = heard
    .filter(({ type = 'word' }) => type === 'word')
    .flatMap(({ text, start, end }) => partsOf(text).map((part) => ({ part, text, start, end })));
  const differences = heard
    .filter(({ type }) => type === 'audio_event')
    .map(({ text, start }) => `a sound at ${start.toFixed(1)} s: ${text}`);
  // The most parts the two can have in common from each place on.
  const common = Array.from({ length: wanted.length + 1 }, () => new Array<number>(said.length + 1).fill(0));
  const at = (i: number, j: number) => common[i]?.[j] ?? 0;
  for (let i = wanted.length - 1; i >= 0; i--) {
    for (let j = said.length - 1; j >= 0; j--) {
      const same = wanted[i]?.part === said[j]?.part;
      (common[i] as number[])[j] = same ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const times: { start: number; end: number }[] = [];
  const settle = (own: typeof wanted, other: typeof said) => {
    const joined = (list: readonly { part: string }[]) => list.map(({ part }) => part).join('');
    if (joined(own) !== joined(other)) {
      for (const index of new Set(own.map((one) => one.index))) differences.push(`"${words[index]}" was not said`);
      for (const { text, start } of other) differences.push(`"${text}" at ${start.toFixed(1)} s is not in the script`);
      return;
    }
    const start = other[0]?.start ?? 0;
    const end = other.at(-1)?.end ?? 0;
    for (const { index } of own) times[index] = { start: times[index]?.start ?? start, end };
  };
  let i = 0;
  let j = 0;
  let from = { i, j };
  while (i < wanted.length || j < said.length) {
    if (i < wanted.length && j < said.length && wanted[i]?.part === said[j]?.part) {
      settle(wanted.slice(from.i, i), said.slice(from.j, j));
      settle(wanted.slice(i, i + 1), said.slice(j, j + 1));
      i++;
      j++;
      from = { i, j };
    } else if (j >= said.length || (i < wanted.length && at(i + 1, j) >= at(i, j + 1))) i++;
    else j++;
  }
  settle(wanted.slice(from.i), said.slice(from.j));
  return { differences, times };
}

/** Every use case in the folder that a browser can run, in the order of the list. */
export function runnableFlows(folder = path.join(__dirname, '../../tests/usecases')): Flow[] {
  return readdirSync(folder, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.usecase.ts'))
    .sort()
    .map((name) => ({ id: path.basename(name, '.usecase.ts').slice(3), file: path.join(folder, name) }))
    .filter(({ file }) => !readFileSync(file, 'utf8').includes("kind: 'reference'"));
}

/** The script beside the use case `file`, or undefined when it has none. */
export function readNarration(file: string): Narration | undefined {
  const script = file.replace(/\.usecase\.ts$/, '.narration.json');
  return existsSync(script) ? JSON.parse(readFileSync(script, 'utf8')) : undefined;
}

const DIRECTION = /\[([^\]]*)\]/g;

/** What is wrong with the marked text of a line. */
function checkMarked({ say, marked }: Line): string[] {
  const problems: string[] = [];
  if (!marked.trim().startsWith('[')) problems.push('"marked" does not start with a direction');
  for (const { 0: direction, 1: moods = '', index } of marked.matchAll(DIRECTION)) {
    if (/\b(happy|amazed)\b/i.test(moods)) problems.push(`"${direction}" makes the voice laugh`);
    if (index > 0 && !/[.!?]\s*$/.test(marked.slice(0, index)))
      problems.push(`"${direction}" is not at the start of a sentence`);
  }
  // Capitals and other marks at the end of a word change the voice, not the words.
  const words = wordsOf(marked.replace(DIRECTION, ' ')).map((text) => ({ text, start: 0, end: 0 }));
  if (compareWords(wordsOf(say), words).differences.length > 0) problems.push('the words of "marked" are not those of "say"');
  return problems;
}

/** The share of the words that a calm direction reads. With less the voice shouts, with more it is flat. */
const CALM = { least: 0.27, most: 0.31 };
const CALM_DIRECTION = /\b(calm|clear|thoughtful|relaxed|serious)\b/i;

function checkCalm(script: Narration): string[] {
  let calm = 0;
  let all = 0;
  for (const [, moods = '', text = ''] of linesOf(script).flatMap(({ marked }) => [
    ...marked.matchAll(/\[([^\]]*)\]([^[]*)/g),
  ])) {
    const count = wordsOf(text).length;
    all += count;
    if (CALM_DIRECTION.test(moods)) calm += count;
  }
  const share = calm / all;
  if (share >= CALM.least && share <= CALM.most) return [];
  return [`${(100 * share).toFixed(1)} % of the words have a calm direction, and the voice needs 27 to 31 %`];
}

/** The most words before the first step with `at`. The picture stands still that long. */
const MOST_STILL_WORDS = 25;

function checkPace({ opening, steps, still }: Narration): string[] {
  const lines = Object.values(steps);
  const first = lines.findIndex(({ at }) => at !== undefined);
  const before = [opening, ...lines.slice(0, first < 0 ? undefined : first)];
  const count = before.flatMap(({ say }) => wordsOf(say)).length;
  if (count <= MOST_STILL_WORDS || still?.trim()) return [];
  return [`${count} words come before the first action, and at most ${MOST_STILL_WORDS} may`];
}

const WORDS_PER_SECOND_SPOKEN = 4.1;
/** An email address or a password at the fastest typing. */
const FIELD_KEYS = 19;

/**
 * Whether the words before the first named click leave time for the typing. Only the line can tell what is typed: "enter",
 * "type" or "fill", and the fields it names after that.
 */
function checkTyping({ say, at }: Line): string[] {
  const [place = -1] = placesOf({ say, at });
  const words = wordsOf(say).slice(0, Math.max(place, 0)).map(bare);
  const verb = words.findIndex((word) => /^(enter|type|fill)$/.test(word));
  if (verb < 0) return [];
  const named = words.slice(verb).filter((word) => /^(email|username|name|phone|password|code|digits)$/.test(word)).length;
  const field = FIELD_SECONDS + FIELD_KEYS * (KEY_SECONDS + SHORTEST_DELAY / 1000);
  const seconds = BEFORE_CLICK + Math.max(named, 1) * field - EARLIEST_START;
  const needed = Math.ceil(seconds * WORDS_PER_SECOND_SPOKEN);
  if (place >= needed) return [];
  const name = withoutMarks([at ?? []].flat()[0] ?? '');
  return [`"${name}" comes after ${place} words, and the typing before it needs ${needed}`];
}

/** Every problem of a script, against the step titles of its use case. */
export function checkNarration(script: Narration, stepTitles: readonly string[] = Object.keys(script.steps ?? {})): string[] {
  const titles = Object.keys(script.steps ?? {});
  const problems =
    JSON.stringify(titles) === JSON.stringify(stepTitles)
      ? []
      : [`its steps are not those of the use case, in order: ${stepTitles.map((title) => `"${title}"`).join(', ')}`];
  const lines: [name: string, line: Line | undefined][] = [
    ['opening', script.opening],
    ...titles.map((title): [string, Line | undefined] => [`step "${title}"`, script.steps[title]]),
    ['closing', script.closing],
  ];
  for (const [name, line] of lines) {
    if (!line?.say?.trim() || !line.marked?.trim()) {
      problems.push(`${name}: "say" and "marked" must both have words`);
      continue;
    }
    problems.push(...checkMarked(line).map((problem) => `${name}: ${problem}`));
    for (const word of wordsOf(line.say)) if (partsOf(word).length === 0) problems.push(`${name}: "${word}" cannot be said`);
    for (const [index, place] of placesOf(line).entries()) {
      const word = [line.at ?? []].flat()[index];
      if (place < 0) problems.push(`${name}: "at" names "${word}", which is not a word of "say" in this order`);
    }
    problems.push(...checkTyping(line).map((problem) => `${name}: ${problem}`));
    for (const [pattern, what] of FORBIDDEN) if (pattern.test(line.say)) problems.push(`${name}: "say" has ${what}`);
  }
  // The counts mean nothing while a line is wrong.
  return problems.length > 0 ? problems : [...checkPace(script), ...checkCalm(script)];
}

/** The name of a script's stored audio: a hash of what the voice reads and how. */
export const audioKey = (script: Narration): string =>
  createHash('sha256')
    .update(JSON.stringify([VOICE, spokenText(script)]))
    .digest('hex');

/** Where the audio of a script and its word times are kept in `folder`. */
export const audioFiles = (script: Narration, folder: string) => ({
  sound: path.join(folder, `${audioKey(script)}.flac`),
  words: path.join(folder, `${audioKey(script)}.json`),
});

export const hasAudio = (script: Narration, folder: string): boolean =>
  Object.values(audioFiles(script, folder)).every((file) => existsSync(file));

/** Gets the audio that is not in `folder` from the store. What the store does not have stays missing. */
export async function downloadAudio(scripts: readonly Narration[], folder: string, fetch = globalThis.fetch): Promise<void> {
  mkdirSync(folder, { recursive: true });
  for (const script of scripts.filter((one) => !hasAudio(one, folder))) {
    for (const file of Object.values(audioFiles(script, folder))) {
      const address = `${STORE}/${path.basename(file)}`;
      const response = await fetch(address);
      if (response.status === 404) break;
      if (!response.ok) throw new Error(`${address} answered ${response.status}`);
      writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
  }
}

/** One message for each flow that cannot be recorded with voice. */
export function missingAudio(flows: readonly Flow[], folder: string): string[] {
  return flows.flatMap(({ id, file }) => {
    const script = readNarration(file);
    if (!script) return [`${id}: no script`];
    return hasAudio(script, folder) ? [] : [`${id}: no stored audio`];
  });
}

/** The loudness of the voice in a video. Its highest peak goes at most `intoLimiter` dB over full scale, for the limiter. */
const LOUDNESS = { lufs: -16, intoLimiter: 6 };

/** What ffmpeg measures with the filter `loudnorm=print_format=json`, which ends its messages. */
export function readLoudness(messages: string): { lufs: number; peak: number } {
  const measured = JSON.parse(messages.slice(messages.lastIndexOf('{'), messages.lastIndexOf('}') + 1));
  return { lufs: Number(measured.input_i), peak: Number(measured.input_tp) };
}

/** The one gain of a voice in dB, and how many dB it then stays too quiet. */
export function gainOf({ lufs, peak }: { lufs: number; peak: number }): { gain: number; short: number } {
  const wanted = LOUDNESS.lufs - lufs;
  const gain = Math.min(wanted, LOUDNESS.intoLimiter - peak);
  return { gain, short: wanted - gain };
}

/** The words of the script with the times of the stored ones, which differ from them in case and marks at most. */
export function timedWords(id: string, lines: readonly { say: string }[], stored: readonly Word[]): Word[] {
  const words = lines.flatMap(({ say }) => wordsOf(say));
  return stored.map((time, index) => {
    const word = words[index] ?? '';
    if (partsOf(word).join() === partsOf(time.word).join()) return { ...time, word };
    throw new Error(`${id}: the script has "${word}" where the stored audio has "${time.word}"`);
  });
}

/** Word times without a voice: reading time, at least 3 s a line. */
export function silentWords(lines: readonly { say: string }[]): Word[] {
  let lineStart = 0;
  return lines.flatMap(({ say }) => {
    const start = lineStart;
    const words = wordsOf(say);
    lineStart += Math.max(SHORTEST_LINE, words.length / WORDS_PER_SECOND + PAUSE);
    return words.map((word, index) => ({
      word,
      start: start + index / WORDS_PER_SECOND,
      end: start + (index + 1) / WORDS_PER_SECOND,
    }));
  });
}

/**
 * One slot per line, from the word times of the whole script. A slot ends where the next one starts. A line without
 * words is a silent card.
 */
export function timeline(lines: readonly Pick<Line, 'say' | 'at'>[], words: readonly Word[]): Slot[] {
  const count = lines.reduce((sum, { say }) => sum + wordsOf(say).length, 0);
  if (count !== words.length) throw new Error(`The script has ${count} words and the audio has ${words.length}`);
  let used = 0;
  let previousEnd = 0;
  const slots = lines.map((line, index): Slot => {
    const { say } = line;
    const own = words.slice(used, used + wordsOf(say).length);
    used += own.length;
    const start = index === 0 ? 0 : (own[0]?.start ?? previousEnd);
    const end = Math.max((own.at(-1)?.end ?? start) + PAUSE, start + SHORTEST_LINE);
    previousEnd = end;
    return { say, words: own, start, end, namedAt: placesOf(line).flatMap((place) => own[place]?.start ?? []) };
  });
  return slots.map((slot, index) => ({ ...slot, end: slots[index + 1]?.start ?? slot.end }));
}

/** The slots with the end of slot `index`, and all that follows it, `seconds` later. */
export function delayFrom(slots: readonly Slot[], index: number, seconds: number): Slot[] {
  return slots.map((slot, at) => {
    if (at < index) return slot;
    if (at === index) return { ...slot, end: slot.end + seconds };
    return {
      ...slot,
      start: slot.start + seconds,
      end: slot.end + seconds,
      namedAt: slot.namedAt.map((at) => at + seconds),
      words: slot.words.map((word) => ({ ...word, start: word.start + seconds, end: word.end + seconds })),
    };
  });
}

/** What a step does to one element: a click, or typing `keys` keys with `delay` milliseconds after each. */
export type Action = { keys?: number; delay?: number };
/** When an action has to happen, in seconds of the video, and the milliseconds after each of its keys. */
export type Move = { at?: number; delay?: number };

/** From the decision to click to the click: the glide, and the wait until the element can be clicked. */
export const BEFORE_CLICK = 0.7;
/** What typing into a field takes besides the delays: the click into it, a look at the result, the keys themselves. */
const FIELD_SECONDS = 1;
const KEY_SECONDS = 0.003;
/** Typing faster than this looks like pasting. */
const SHORTEST_DELAY = 20;
/** How long before its line a step may start. The voice pauses for at least a second there. */
const EARLIEST_START = 0.5;

/**
 * When each action of a step happens, and how fast it types, so that each named action falls on its word. `step` is its
 * name in an error, `start` its start, `namedAt` the times of the words. When even the fastest typing does not fit, the step
 * starts `early` by the seconds that are missing.
 */
export function movesOf(
  step: string,
  actions: readonly Action[],
  start: number,
  namedAt: readonly number[],
): { early: number; moves: Move[] } {
  const clicks = actions.filter(({ keys }) => keys === undefined);
  const named = (clicks.length > 0 ? clicks : actions).slice(0, namedAt.length);
  if (named.length < namedAt.length) {
    throw new Error(`${step}: "at" names ${namedAt.length} clicks and the step has ${named.length}`);
  }
  const moves = actions.map((action): Move => ({ at: namedAt[named.indexOf(action)], delay: action.delay }));
  let early = 0;
  let from = start;
  let first = 0;
  for (const [index, { at }] of moves.entries()) {
    if (at === undefined) continue;
    const before = actions.slice(first, index);
    const secondsWith = (delayOf: (delay: number) => number) =>
      before.reduce(
        (sum, { keys = 0, delay = 0 }) => sum + FIELD_SECONDS + keys * (KEY_SECONDS + delayOf(delay) / 1000),
        BEFORE_CLICK,
      );
    const shortest = secondsWith(() => SHORTEST_DELAY);
    if (first === 0) early = Math.min(Math.max(shortest - (at - start), 0), EARLIEST_START);
    const available = at - from + (first === 0 ? early : 0);
    if (before.length > 0 && shortest - available > 0.001) {
      throw new Error(
        `${step}: the typing before click ${named.indexOf(actions[index] as Action) + 1} needs ${shortest.toFixed(1)} s and has ${available.toFixed(1)} s; move its word`,
      );
    }
    const longest = secondsWith((delay) => delay);
    const share = longest > available ? (available - shortest) / (longest - shortest) : 1;
    for (const move of moves.slice(first, index)) {
      if (move.delay !== undefined) move.delay = SHORTEST_DELAY + (move.delay - SHORTEST_DELAY) * share;
    }
    from = at;
    first = index + 1;
  }
  return { early, moves };
}

/** The words in lines of 44 characters. A caption has at most two. */
const wrap = (words: readonly string[]): string[] => {
  const lines: string[] = [];
  for (const word of words) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + 1 + word.length <= CUE_LINE) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
};
const fits = (words: readonly string[]) => wrap(words).length <= 2;

/** The fewest words of a caption that is a part of a sentence. */
const FEWEST_WORDS = 3;
const JOINING = /^(and|but|because|so|or|when|while|if|which|that|who)$/i;

/** A sentence in parts that fit a caption, cut at a comma, else before a joining word, else where the caption is full. */
function partsOfSentence(words: readonly string[]): string[][] {
  if (fits(words)) return [[...words]];
  const full = words.map((_, index) => index).filter((at) => at > 0 && fits(words.slice(0, at)));
  const cuts = full.filter((at) => at >= FEWEST_WORDS && words.length - at >= FEWEST_WORDS);
  const isComma = (at: number) => /,$/.test(words[at - 1] ?? '');
  const pauses = cuts.filter((at) => isComma(at) || JOINING.test(words[at] ?? ''));
  const inTwo = pauses.filter((at) => fits(words.slice(at)));
  const best = inTwo.length > 0 ? inTwo : pauses;
  const cut = best.filter(isComma).at(-1) ?? best.at(-1) ?? cuts.at(-1) ?? full.at(-1) ?? 1;
  return [words.slice(0, cut), ...partsOfSentence(words.slice(cut))];
}

/** The words in captions. A sentence that does not fit whole into the caption before it starts a new one. */
function cueTexts(words: readonly string[]): string[][] {
  const captions: string[][] = [];
  let from = 0;
  for (const [index, word] of words.entries()) {
    if (!/[.?!]$/.test(word) && index < words.length - 1) continue;
    const sentence = words.slice(from, index + 1);
    from = index + 1;
    const last = captions.at(-1);
    if (last && fits([...last, ...sentence])) last.push(...sentence);
    else captions.push(...partsOfSentence(sentence));
  }
  return captions.map(wrap);
}

/** The captions: each stays until the next one, inside the slot of its line. */
export function cues(slots: readonly Slot[]): Cue[] {
  return slots.flatMap((slot, place) => {
    let used = 0;
    const own = cueTexts(slot.words.map(({ word }) => word)).map((lines) => {
      const start = slot.words[used]?.start ?? slot.start;
      used += wordsOf(lines.join(' ')).length;
      return { start, text: lines.join('\n') };
    });
    // The next step may start before its line, and the caption stays until the line.
    const end = slots[place + 1]?.words[0]?.start ?? slot.end;
    return own.map((cue, index) => ({ ...cue, end: own[index + 1]?.start ?? end }));
  });
}

const stamp = (seconds: number, separator: string) =>
  new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23).replace('.', separator);

export const toSrt = (list: readonly Cue[]): string =>
  list.map(({ start, end, text }, index) => `${index + 1}\n${stamp(start, ',')} --> ${stamp(end, ',')}\n${text}\n`).join('\n');

export const toVtt = (list: readonly Cue[]): string =>
  `WEBVTT\n\n${list.map(({ start, end, text }) => `${stamp(start, '.')} --> ${stamp(end, '.')}\n${text}\n`).join('\n')}`;
