import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import type { RunnableEntry } from '../entry';
import { cues, type Slot, toSrt, toVtt } from './narration';

const run = promisify(execFile);

/** The filmed screen, which the browser window fills. */
export const SCREEN = { width: 1430, height: 1974 };
export const VIDEOS = path.join(__dirname, '../../videos');

/** A click, in seconds of the film and pixels of the filmed screen. */
export type Click = { at: number; x: number; y: number };

/** A part of the filmed screen at one moment, in the same units. */
export type Still = { at: number; x: number; y: number; width: number; height: number };

/** A part of the film, in seconds. */
export type Span = { start: number; end: number };

const FRAME = { width: 2560, height: 1440 };
const POSTER = { width: 1280, height: 720 };
const MARGIN = 20;
const HEIGHT = FRAME.height - 2 * MARGIN;
const WINDOW = { width: 2 * Math.round((SCREEN.width * HEIGHT) / SCREEN.height / 2), height: HEIGHT };
const LEFT = FRAME.width - WINDOW.width - MARGIN;
/** ffmpeg would take every processor of the machine. Before an input this limits its reader, before the output the encoder. */
export const THREADS = ['-threads', '2'];
export const FILTER_THREADS = ['-filter_threads', '2', '-filter_complex_threads', '2'];
const RING = 96;
const RING_SECONDS = 0.5;
const GROUND = '#0f1117';
/** The title card stays at most this long. A longer opening line goes on over the first screen. */
const TITLE_SECONDS = 3;

const font = (name: string) =>
  readFileSync(path.join(__dirname, `../../../src/styles/fonts/inter-${name}-opsz-normal.woff2`)).toString('base64');
/** A word with a hyphen, such as "sign-in", stays on one line. */
const toHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replace(/\S+-\S+/g, (word) => `<span style="white-space: nowrap">${word}</span>`);

const pictureOf = (body: string) => `<style>
  @font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${font('latin')}) }
  @font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${font('latin-ext')});
    unicode-range: U+100-2BA, U+1E00-1E9F }
  * { margin: 0; box-sizing: border-box }
  body { width: ${FRAME.width}px; height: ${FRAME.height}px; overflow: hidden; font-family: Inter; color: #f2f4f8 }
  main { position: absolute; inset: 0; padding: 0 160px; display: flex; flex-direction: column; justify-content: center }
  main.card { background: ${GROUND} }
  main.step { right: auto; width: ${LEFT}px; padding: 0 90px; z-index: 1 }
  .hole { position: absolute; left: ${LEFT}px; top: ${MARGIN}px; width: ${WINDOW.width}px; height: ${WINDOW.height}px;
    border-radius: 18px; box-shadow: 0 0 0 2px #2b3040, 0 0 0 ${FRAME.width}px ${GROUND} }
  .name { color: #a5a0ff; font-size: 64px; font-weight: 600 }
  .quiet { color: #8b93a3; font-size: 60px; font-weight: 500; line-height: 1.35 }
  .flow { color: #a5a0ff; font-size: 76px; font-weight: 600; line-height: 1.2; text-wrap: balance }
  h1 { font-size: 144px; font-weight: 700; line-height: 1.12; letter-spacing: -0.025em; text-wrap: balance }
  main.step h1 { font-size: 124px }
</style>${body}`;

const stepPicture = (entry: RunnableEntry, index: number) =>
  pictureOf(`<div class="hole"></div><main class="step">
    <p class="flow">${toHtml(entry.title)}</p>
    <p class="quiet" style="margin-top: 120px">Step ${index + 1} of ${entry.steps.length}</p>
    <h1 style="margin-top: 24px">${toHtml(entry.steps[index]?.title ?? '')}</h1>
  </main>`);

const titleCard = (entry: RunnableEntry) =>
  pictureOf(`<main class="card"><p class="name">Passflow</p><h1 style="margin-top: 36px">${toHtml(entry.title)}</h1></main>`);

const endCard = (entry: RunnableEntry) =>
  pictureOf(`<main class="card"><h1>${toHtml(entry.title)}</h1><p class="name" style="margin-top: 72px">Read the docs</p>
    <p class="quiet" style="margin-top: 16px">${toHtml(entry.docs.replace(/^https:\/\/|#.*$/g, ''))}</p></main>`);

/** The title beside the content of the filled screen, for a player as small as 720 pixels. */
const posterCard = (entry: RunnableEntry, still: Still, shot: string) => {
  const scale = Math.min(640 / still.width, 660 / still.height);
  const width = Math.round(still.width * scale);
  const px = (value: number) => `${(value * scale).toFixed(1)}px`;
  return pictureOf(`<main class="card" style="width: ${POSTER.width}px; height: ${POSTER.height}px; padding: 0 30px 0 56px; flex-direction: row;
      align-items: center; justify-content: space-between">
    <h1 style="width: ${POSTER.width - width - 126}px; font-size: 68px">${toHtml(entry.title)}</h1>
    <div style="width: ${width}px; height: ${px(still.height)}; border-radius: 16px;
      background: url(data:image/png;base64,${shot}) -${px(still.x)} -${px(still.y)} / ${px(SCREEN.width)} auto"></div></main>`);
};

const ring = `<style>body { margin: 0 } div { width: ${RING}px; height: ${RING}px; box-sizing: border-box; border-radius: 50%;
  border: 8px solid #6d66ff; background: #6d66ff40 }</style><div></div>`;

/** Draws the cards, the frame of each step and the ring as pictures in `work`. */
async function drawPictures(entry: RunnableEntry, work: string): Promise<string[]> {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: FRAME });
  const pictures = [titleCard(entry), ...entry.steps.map((_, index) => stepPicture(entry, index)), endCard(entry)];
  const files: string[] = [];
  for (const [index, html] of pictures.entries()) {
    const file = path.join(work, `picture-${index}.png`);
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: file, omitBackground: true });
    files.push(file);
  }
  await page.setContent(ring);
  await page.locator('div').screenshot({ path: path.join(work, 'ring.png'), omitBackground: true });
  await browser.close();
  return files;
}

/** Makes the poster from the screen at the moment of `still`. */
async function drawPoster(entry: RunnableEntry, still: Still, screen: string, output: string, work: string): Promise<void> {
  const shot = path.join(work, 'still.png');
  await run('ffmpeg', [
    '-y',
    '-v',
    'error',
    ...THREADS,
    '-ss',
    still.at.toFixed(3),
    '-i',
    screen,
    '-frames:v',
    '1',
    ...THREADS,
    shot,
  ]);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: POSTER });
  await page.setContent(posterCard(entry, still, readFileSync(shot).toString('base64')));
  await page.evaluate(() => document.fonts.ready);
  // The docs load many posters at once, so each stays below 40 KB.
  for (const quality of [75, 65, 55, 45]) {
    const { length } = await page.screenshot({ path: output, type: 'jpeg', quality });
    if (length <= 40_000) break;
  }
  await browser.close();
}

export type Film = {
  entry: RunnableEntry;
  /** The opening, one slot per step, the closing. */
  slots: Slot[];
  clicks: Click[];
  screen: string;
  /** Second of the film at which the video starts. */
  begin: number;
  /** Where the address bar shows a token. The video holds the last picture before each. */
  tokens: Span[];
  still?: Still;
  sound?: { file: string; lead: number };
  work: string;
};

/** The spans in order, those that touch as one: a held picture must not come from inside another span. */
export function joinSpans(spans: readonly Span[]): Span[] {
  const joined: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = joined.at(-1);
    if (last && span.start <= last.end + 0.1) last.end = Math.max(last.end, span.end);
    else joined.push({ ...span });
  }
  return joined;
}

/** The last picture of the film before `second`. */
async function pictureBefore(second: number, screen: string, output: string): Promise<string> {
  const from = Math.max(0, second - 1);
  const part = [...FILTER_THREADS, ...THREADS, '-ss', from.toFixed(3), '-t', (second - from).toFixed(3), '-i', screen];
  await run('ffmpeg', ['-y', '-v', 'error', ...part, '-vf', 'reverse', '-frames:v', '1', ...THREADS, output]);
  return output;
}

/** Makes <id>.mp4, .srt, .vtt and .jpg. Returns the length of the video in seconds. */
export async function render({ entry, slots, clicks, still, screen, begin, tokens, sound, work }: Film): Promise<number> {
  mkdirSync(VIDEOS, { recursive: true });
  const output = path.join(VIDEOS, entry.id);
  const seconds = slots.at(-1)?.end ?? 0;
  const pictures = await drawPictures(entry, work);
  // What ends before the video starts needs no held picture.
  const landings = joinSpans(tokens).filter(({ end }) => end > begin);
  const held: string[] = [];
  for (const [index, { start }] of landings.entries()) {
    held.push(await pictureBefore(start, screen, path.join(work, `held-${index}.png`)));
  }
  const holds = landings.map(({ start, end }, index) => {
    const during = `gte(t,${(start - begin).toFixed(3)})*lt(t,${(end - begin).toFixed(3)})`;
    return `[film${index}][${index + 1}:v]overlay=format=gbrp:enable='${during}'[film${index + 1}]`;
  });
  const scale = WINDOW.height / SCREEN.height;
  const rings = clicks.map(({ at, x, y }, index) => {
    const left = Math.round(LEFT + x * scale - RING / 2);
    const top = Math.round(MARGIN + y * scale - RING / 2);
    return [
      `[${held.length + index + 1}:v]format=rgba,fade=t=out:st=0:d=${RING_SECONDS}:alpha=1,setpts=PTS+${(at - begin).toFixed(3)}/TB[ring${index}]`,
      `[window${index}][ring${index}]overlay=${left}:${top}:eof_action=pass:format=gbrp[window${index + 1}]`,
    ].join(';');
  });
  const first = held.length + clicks.length + 1;
  const titleEnd = Math.min(TITLE_SECONDS, slots[0]?.end ?? 0);
  const layers = pictures.map((_, index) => {
    const start = index === 1 ? titleEnd : (slots[index]?.start ?? 0);
    const end = index === 0 ? titleEnd : (slots[index]?.end ?? 0);
    const shown = `gte(t,${start.toFixed(3)})*lt(t,${end.toFixed(3)})`;
    return `[layer${index}][${first + index}:v]overlay=format=gbrp:enable='${shown}'[layer${index + 1}]`;
  });
  const filters = [
    '[0:v]fps=30[film0]',
    ...holds,
    `[film${held.length}]scale=${WINDOW.width}:${WINDOW.height}:flags=lanczos,pad=${FRAME.width}:${FRAME.height}:${LEFT}:${MARGIN}:0x0f1117,tpad=stop=-1:stop_mode=clone[window0]`,
    ...rings,
    `[window${clicks.length}]null[layer0]`,
    ...layers,
    `[layer${pictures.length}]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[picture]`,
    ...(sound ? [`[${first + pictures.length}:a]adelay=${sound.lead * 1000}:all=1,apad[sound]`] : []),
  ];
  // A picture needs one thread to read.
  const picture = (file: string) => ['-threads', '1', '-i', file];
  await run('ffmpeg', [
    ...['-y', '-v', 'error', ...FILTER_THREADS, ...THREADS, '-ss', begin.toFixed(3), '-i', screen],
    ...held.flatMap(picture),
    ...clicks.flatMap(() => [
      '-loop',
      '1',
      '-framerate',
      '30',
      '-t',
      String(RING_SECONDS),
      ...picture(path.join(work, 'ring.png')),
    ]),
    ...pictures.flatMap(picture),
    ...(sound ? ['-i', sound.file] : []),
    ...['-filter_complex', filters.join(';'), '-map', '[picture]'],
    ...(sound ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', '192k'] : []),
    ...['-t', seconds.toFixed(3), '-r', '30', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '18'],
    ...THREADS,
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart'],
    `${output}.mp4`,
  ]);

  if (still) await drawPoster(entry, still, screen, `${output}.jpg`, work);
  const captions = cues(slots);
  writeFileSync(`${output}.srt`, toSrt(captions));
  writeFileSync(`${output}.vtt`, toVtt(captions));
  return seconds;
}
