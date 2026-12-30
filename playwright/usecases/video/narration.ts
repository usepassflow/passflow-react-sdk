import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** `say` is the approved line and the caption. `marked` is the same words with [directions] for the voice. */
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
export type Narration = { opening: Line; steps: Record<string, Line>; closing: Line };

/** One spoken word of `say`, in seconds. */
export type Word = { word: string; start: number; end: number };

/** The part of the video that belongs to one line, in seconds from the start of the video. */
export type Slot = { say: string; words: Word[]; start: number; end: number; namedAt: number[] };

export type Cue = { start: number; end: number; text: string };

export type Flow = { id: string; file: string };

/** Part of the audio key, so a change of the voice asks for new audio. */
export const VOICE = { shortestPause: 1 };

const WORDS_PER_SECOND = 2.5;
const SHORTEST_LINE = 3;
const PAUSE = 1;
const CUE_LINE = 44;

const FORBIDDEN: [pattern: RegExp, what: string][] = [
  [/[\w.+-]+@(?!example\.com\b)[\w-]+(\.[\w-]+)+/i, 'an email address outside example.com'],
  [/\beyJ[\w-]+|\b(sk|pk)_(live|test)_/, 'a token'],
  [/\b[A-Z]{2,}-\d{2,}\b/, 'a ticket id'],
  [/[$€£]\s?\d/, 'a price'],
  [/\bv\d+\b|\b\d+\.\d+/i, 'a version number'],
  [/third-party app/i, '"third-party app"'],
];

const wordsOf = (text: string) => text.split(/\s+/).filter(Boolean);
const bare = (word: string) => word.toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
/** The places in `say` of the words of `at`, each after the one before. A word that is not there has the place -1. */
const placesOf = ({ say, at = [] }: { say: string; at?: string | string[] }): number[] => {
  let after = 0;
  return [at].flat().map((name) => {
    const place = wordsOf(say).findIndex((word, index) => index >= after && bare(name) !== '' && bare(word) === bare(name));
    after = place + 1;
    return place;
  });
};
const withoutDirections = (marked: string) => wordsOf(marked.replace(/\[[^\]]*\]/g, ' '));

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

/** Every problem of a script, against the step titles of its use case. */
export function checkNarration(script: Narration, stepTitles: readonly string[]): string[] {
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
    // Capitals and other marks at the end of a word change the voice, not the words.
    if (withoutDirections(line.marked).map(bare).join(' ') !== wordsOf(line.say).map(bare).join(' ')) {
      problems.push(`${name}: the words of "marked" are not those of "say"`);
    }
    for (const [index, place] of placesOf(line).entries()) {
      const word = [line.at ?? []].flat()[index];
      if (place < 0) problems.push(`${name}: "at" names "${word}", which is not a word of "say" in this order`);
    }
    for (const [pattern, what] of FORBIDDEN) if (pattern.test(line.say)) problems.push(`${name}: "say" has ${what}`);
  }
  return problems;
}

/** The name of a script's stored audio: a hash of what the voice reads and how. */
export const audioKey = (script: Narration): string =>
  createHash('sha256')
    .update(
      JSON.stringify([VOICE, [script.opening, ...Object.values(script.steps), script.closing].map((line) => line.marked)]),
    )
    .digest('hex');

/** Where the audio of a script and its word times are kept in `folder`. */
export const audioFiles = (script: Narration, folder: string) => ({
  sound: path.join(folder, `${audioKey(script)}.flac`),
  words: path.join(folder, `${audioKey(script)}.json`),
});

/** One message for each flow that cannot be recorded with voice. */
export function missingAudio(flows: Flow[], folder = ''): string[] {
  return flows.flatMap(({ id, file }) => {
    const script = readNarration(file);
    if (!script) return [`${id}: no script`];
    const stored = Object.values(audioFiles(script, folder)).every((name) => existsSync(name));
    return stored ? [] : [`${id}: no stored audio`];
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

/**
 * When each action of a step happens, and how fast it types, so that each named action falls on its word. `step` is its
 * name in an error, `start` its start, `namedAt` the times of the words.
 */
export function movesOf(step: string, actions: readonly Action[], start: number, namedAt: readonly number[]): Move[] {
  const clicks = actions.filter(({ keys }) => keys === undefined);
  const named = (clicks.length > 0 ? clicks : actions).slice(0, namedAt.length);
  if (named.length < namedAt.length) {
    throw new Error(`${step}: "at" names ${namedAt.length} clicks and the step has ${named.length}`);
  }
  const moves = actions.map((action): Move => ({ at: namedAt[named.indexOf(action)], delay: action.delay }));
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
    const available = at - from;
    const shortest = secondsWith(() => SHORTEST_DELAY);
    if (before.length > 0 && shortest > available) {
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
  return moves;
}

/** The words in groups of at most two lines of 44 characters. A new sentence that does not fit whole starts a group. */
function cueTexts(words: readonly string[]): string[][] {
  const wrap = (group: readonly string[]) => {
    const lines: string[] = [];
    for (const word of group) {
      const last = lines.at(-1);
      if (last !== undefined && last.length + 1 + word.length <= CUE_LINE) lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  };
  const groups: string[][] = [];
  let group: string[] = [];
  for (const [index, word] of words.entries()) {
    const sentenceEnd = words.findIndex((other, at) => at >= index && /[.?!]$/.test(other));
    const sentence = words.slice(index, sentenceEnd < 0 ? undefined : sentenceEnd + 1);
    const startsSentence = /[.?!]$/.test(words[index - 1] ?? '');
    if (group.length > 0 && wrap([...group, ...(startsSentence ? sentence : [word])]).length > 2) {
      groups.push(group);
      group = [];
    }
    group.push(word);
  }
  if (group.length > 0) groups.push(group);
  return groups.map(wrap);
}

/** The captions: each stays until the next one, inside the slot of its line. */
export function cues(slots: readonly Slot[]): Cue[] {
  return slots.flatMap((slot) => {
    let used = 0;
    const own = cueTexts(slot.words.map(({ word }) => word)).map((lines) => {
      const start = slot.words[used]?.start ?? slot.start;
      used += wordsOf(lines.join(' ')).length;
      return { start, text: lines.join('\n') };
    });
    return own.map((cue, index) => ({ ...cue, end: own[index + 1]?.start ?? slot.end }));
  });
}

const stamp = (seconds: number, separator: string) =>
  new Date(Math.round(seconds * 1000)).toISOString().slice(11, 23).replace('.', separator);

export const toSrt = (list: readonly Cue[]): string =>
  list.map(({ start, end, text }, index) => `${index + 1}\n${stamp(start, ',')} --> ${stamp(end, ',')}\n${text}\n`).join('\n');

export const toVtt = (list: readonly Cue[]): string =>
  `WEBVTT\n\n${list.map(({ start, end, text }) => `${stamp(start, '.')} --> ${stamp(end, '.')}\n${text}\n`).join('\n')}`;
