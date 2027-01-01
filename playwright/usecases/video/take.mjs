import { spawnSync } from 'node:child_process';
import { compareWords, gainOf, readLoudness, VOICE } from './narration.ts';

/** The rate of the stored sound. */
export const RATE = 48_000;
/** The rate the pitch is read at. */
const LOW_RATE = 8_000;
/** The middle pitch every video aims at, so that they sound alike. A take outside it is still good: see `bestTake`. */
const PITCH = { min: 145, max: 160 };
/** How many dB too quiet a take may stay in the video. */
const QUIETEST = 1;

/** Runs ffmpeg and returns what it wrote. */
function ffmpeg(args, input) {
  // The environment has the API key, which ffmpeg does not need.
  const options = { input, maxBuffer: 2 ** 30, env: { PATH: process.env.PATH } };
  const run = spawnSync('ffmpeg', ['-hide_banner', '-y', '-threads', '2', ...args], options);
  if (run.error?.code === 'ENOENT') throw new Error('Install ffmpeg first');
  if (run.error || run.status !== 0) {
    throw new Error(`ffmpeg failed: ${run.error?.message ?? String(run.stderr).trim().split('\n').at(-1)}`);
  }
  return run;
}

function samplesOf(file, rate) {
  const { stdout } = ffmpeg(['-v', 'error', '-i', file, '-f', 's16le', '-ac', '1', '-ar', String(rate), '-']);
  return new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length / 2);
}

/** What the judge needs of a sound file. */
export function readSound(file) {
  const { stderr } = ffmpeg(['-i', file, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
  return { samples: samplesOf(file, RATE), low: samplesOf(file, LOW_RATE), ...readLoudness(String(stderr)) };
}

export function writeFlac(file, samples) {
  const bytes = Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
  ffmpeg(['-v', 'error', '-f', 's16le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', file], bytes);
}

const endsSentence = (word) => /[.?!]["')]?$/.test(word);
const decibels = (samples) =>
  10 * Math.log10(samples.reduce((sum, value) => sum + (value / 32_768) ** 2, 0) / samples.length + 1e-12);

/** The loudness of each hundredth of a second, in dB. */
const levelsOf = (samples) =>
  Array.from({ length: Math.floor((samples.length * 100) / RATE) }, (_, index) =>
    decibels(samples.subarray((index * RATE) / 100, ((index + 1) * RATE) / 100)),
  );

/**
 * Makes each pause between two sentences at least VOICE.pause.shortest long, with silence at its quietest moment. The
 * speech itself is never cut or joined. A pause that is too long, or never quiet, is a problem.
 */
export function padPauses(samples, words, times) {
  const { shortest, longest, quiet, silent } = VOICE.pause;
  const levels = levelsOf(samples);
  const problems = [];
  const inserts = [];
  for (const [index, word] of words.slice(0, -1).entries()) {
    if (!endsSentence(word)) continue;
    // The recognized times are off by up to a tenth of a second, so the pause is the longest quiet stretch around them.
    const low = Math.floor((times[index].start + 0.05) * 100);
    const high = Math.min(Math.ceil(times[index + 1].end * 100), levels.length);
    let pause = { from: low, length: 0 };
    let from = low;
    for (let at = low; at <= high; at++) {
      if (at < high && levels[at] < quiet) continue;
      if (at - from > pause.length) pause = { from, length: at - from };
      from = at + 1;
    }
    const seconds = pause.length / 100;
    const name = `the pause at "${word} ${words[index + 1]}" is ${seconds.toFixed(2)} s`;
    if (seconds > longest) problems.push(`${name}, over ${longest} s`);
    if (seconds >= shortest) continue;
    const middle = levels.slice(pause.from + Math.floor(pause.length / 4), pause.from + Math.ceil((pause.length * 3) / 4));
    const quietest = Math.min(...middle);
    if (!(quietest < silent)) {
      problems.push(`${name}, and it has no silent moment to make it longer`);
      continue;
    }
    const place = pause.from + Math.floor(pause.length / 4) + middle.indexOf(quietest);
    inserts.push({ at: ((place + 0.5) * RATE) / 100, count: Math.round((shortest - seconds) * RATE) });
  }
  const padded = new Int16Array(samples.length + inserts.reduce((sum, { count }) => sum + count, 0));
  let read = 0;
  let written = 0;
  for (const { at, count } of [...inserts, { at: samples.length, count: 0 }]) {
    padded.set(samples.subarray(read, at), written);
    written += at - read + count;
    read = at;
  }
  const later = (time) => time + inserts.reduce((sum, { at, count }) => sum + (at <= time * RATE ? count : 0), 0) / RATE;
  return { samples: padded, times: times.map(({ start, end }) => ({ start: later(start), end: later(end) })), problems };
}

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

/** The pitch every 20 ms in semitones over 100 Hz, or undefined where nobody speaks. The method is YIN, from 65 to 307 Hz. */
function pitches(low) {
  const [size, shortest, longest] = [256, 26, 123];
  const found = [];
  const difference = new Float64Array(longest + 2);
  for (let from = 0; from + size + longest + 2 < low.length; from += LOW_RATE / 50) {
    let lag;
    if (decibels(low.subarray(from, from + size)) >= -40) {
      let sum = 0;
      for (let shift = 1; shift <= longest + 1; shift++) {
        let value = 0;
        for (let index = from; index < from + size; index++) value += (low[index] - low[index + shift]) ** 2;
        sum += value;
        difference[shift] = (value * shift) / (sum + 1e-12);
      }
      for (let shift = shortest; shift <= longest && !lag; shift++) {
        if (difference[shift] < 0.12 && difference[shift] <= difference[shift + 1]) lag = shift;
      }
    }
    found.push(lag && 12 * Math.log2(LOW_RATE / lag / 100));
  }
  return found;
}

/** `hertz` is the middle pitch. `change` is how much it differs from sentence to sentence, in semitones: how lively it is. */
export function pitchOf(low, words, times) {
  const all = pitches(low);
  const sentences = [];
  let from = times[0].start;
  for (const [index, word] of words.entries()) {
    if (!endsSentence(word) && index < words.length - 1) continue;
    const own = all.slice(Math.floor(from * 50), Math.ceil(times[index].end * 50));
    // A value far from its neighbours is a mistake of the method.
    const sure = own.filter((value, at) => {
      const near = own.slice(Math.max(0, at - 2), at + 3).filter((other) => other !== undefined);
      return value !== undefined && near.length >= 3 && Math.abs(value - median(near)) < 2;
    });
    if (sure.length > 20) sentences.push(median(sure));
    from = times[index + 1]?.start;
  }
  const voiced = all.filter((value) => value !== undefined);
  if (voiced.length === 0 || sentences.length < 2) return { hertz: 0, change: 0 };
  const mean = sentences.reduce((sum, value) => sum + value, 0) / sentences.length;
  const change = Math.sqrt(sentences.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sentences.length);
  return { hertz: Math.round(100 * 2 ** (median(voiced) / 12)), change };
}

/** How many Hz a pitch is outside the range, 0 inside it. */
const outside = ({ hertz }) => Math.max(PITCH.min - hertz, hertz - PITCH.max, 0);

/** The take to keep of those that passed: the liveliest inside the pitch range, or else the closest to it. */
export const bestTake = (takes) =>
  [...takes].sort((a, b) => outside(a.pitch) - outside(b.pitch) || b.pitch.change - a.pitch.change)[0];

/** Checks one take: its words, then its pauses, pitch and loudness. `words` are those of the script, `heard` those of the recognition. */
export function judgeTake({ samples, low, lufs, peak }, words, heard) {
  const { differences, times } = compareWords(words, heard);
  // Without the right words nothing else can be measured at its place.
  if (differences.length > 0) return { problems: differences };
  const padded = padPauses(samples, words, times);
  const pitch = pitchOf(low, words, times);
  const problems = [...padded.problems];
  if (pitch.hertz === 0) problems.push('its pitch is not readable');
  const { short } = gainOf({ lufs, peak });
  if (short > QUIETEST) problems.push(`one high peak keeps it ${short.toFixed(1)} dB too quiet`);
  return { problems, pitch, samples: padded.samples, times: padded.times };
}
