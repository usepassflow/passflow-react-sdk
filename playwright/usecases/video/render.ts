import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import type { RunnableEntry } from '../entry';
import type { Shown } from './address';
import { cues, gainOf, readLoudness, type Slot, toSrt, toVtt } from './narration';

const run = promisify(execFile);

/** The filmed screen, which the browser window fills. */
export const SCREEN = { width: 1430, height: 1974 };
/** The height of the browser's bars above the page, in CSS pixels. */
export const BARS = 87;
/** Where the address bar has its text, in pixels of the filmed screen. */
const ADDRESS = { x: 312, y: 94, width: 934, height: 64 };
/** Where the first tab has its title. */
const TAB = { x: 140, y: 16, width: 354, height: 56 };
/** From one tab to the next. */
const TAB_STEP = 476;
/** Where the browser shows the address of the link under the pointer. */
const LINK = { x: 0, y: SCREEN.height - 48, width: SCREEN.width, height: 48 };
export const VIDEOS = path.join(__dirname, '../../videos');

/** A click, in seconds of the film and pixels of the filmed screen. */
export type Click = { at: number; x: number; y: number };

/** A part of the filmed screen at one moment, in the same units. */
export type Still = { at: number; x: number; y: number; width: number; height: number };

/** A part of the film, in seconds. */
export type Span = { start: number; end: number };

/** What the bars of the browser show from `at` on: the address of the page in front, and the titles of all tabs of its window. */
export type Address = Omit<Shown, 'tab'> & { at: number; tabs: string[]; front: number };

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
/** A word with a hyphen, such as "sign-in", stays on one line, and "a", "an" and "the" stay with the next word. */
export const toHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replace(/\S+-\S+/g, (word) => `<span style="white-space: nowrap">${word}</span>`)
    .replace(/\b(an?|the) /gi, '$1&nbsp;');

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

/** The text of the address bar in the font and the colours of the browser. */
const addressPicture = ({ host, rest }: Address) => `<style>body { margin: 0 }
  div { box-sizing: border-box; width: ${ADDRESS.width}px; height: ${ADDRESS.height}px; padding-left: 4px; background: #edf2fa;
    font: 28px/${ADDRESS.height}px system-ui; color: #474747; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  span { color: #1f1f1f }</style><div><span>${toHtml(host)}</span>${toHtml(rest)}</div>`;

/** The title of a tab, in the same way. */
const tabPicture = (title: string, isFront: boolean) => `<style>body { margin: 0 }
  div { box-sizing: border-box; width: ${TAB.width}px; height: ${TAB.height}px; padding-left: 4px;
    font: 24px/${TAB.height}px system-ui; ${isFront ? 'background: #fff; color: #1f1f1f' : 'background: #d3e3fd; color: #474747'}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis }
  </style><div>${toHtml(title)}</div>`;

/** Draws the cards and the frame of each step, the addresses and the ring as pictures in `work`. */
async function drawPictures(entry: RunnableEntry, addresses: Address[], work: string): Promise<string[]> {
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
  for (const [index, address] of addresses.entries()) {
    const tabs = address.tabs.map((title, tab) => tabPicture(title, tab === address.front));
    for (const [part, html] of [addressPicture(address), ...tabs].entries()) {
      await page.setContent(html);
      await page.locator('div').screenshot({ path: path.join(work, `bars-${index}-${part}.png`) });
    }
  }
  await page.setContent(ring);
  await page.locator('div').screenshot({ path: path.join(work, 'ring.png'), omitBackground: true });
  await browser.close();
  return files;
}

/** Makes the poster from `shot`, the screen at the moment of `still`. */
async function drawPoster(entry: RunnableEntry, still: Still, shot: string, output: string): Promise<void> {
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
  /** Drawn over the address bar and the tabs for the whole video, because an address can hold a secret. */
  addresses: Address[];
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

/** What the bars show in the video, in its seconds. The address of a page comes with its picture, not while the old one is held. */
export function barsOf(addresses: readonly Address[], held: readonly Span[], begin: number, seconds: number): Address[] {
  return addresses
    .map((address) => {
      const at = address.at - begin;
      return { ...address, at: held.find(({ start, end }) => at > start - 0.3 && at < end)?.end ?? at };
    })
    .filter(({ at }, index, all) => at < seconds && (all[index + 1]?.at ?? Number.POSITIVE_INFINITY) > Math.max(at, 0))
    .filter((address, index, all) => JSON.stringify(address) !== JSON.stringify({ ...all[index - 1], at: address.at }));
}

/** A quiet room under the whole video, about -58 dB. Between two sentences digital silence sounds like a fault. */
const ROOM = 'anoisesrc=color=brown:sample_rate=48000:amplitude=0.02:seed=7,highpass=f=60,lowpass=f=6000,volume=-8.7dB';

/** The format of the stored voice. */
const SOUND = ['-f', 'flac'];

/** The filters of the sound: the voice whole, at one gain, over the room. */
async function soundFilters(input: number, { file, lead }: { file: string; lead: number }): Promise<string[]> {
  const { stderr } = await run('ffmpeg', [
    '-nostats',
    ...SOUND,
    '-i',
    file,
    '-af',
    'loudnorm=print_format=json',
    '-f',
    'null',
    '-',
  ]);
  const { gain } = gainOf(readLoudness(stderr));
  return [
    `[${input}:a]aformat=sample_rates=48000:channel_layouts=mono,volume=${gain.toFixed(2)}dB,adelay=${lead * 1000}:all=1,apad[voice]`,
    `${ROOM}[room]`,
    '[voice][room]amix=inputs=2:normalize=0,alimiter=limit=0.8:level=disabled[sound]',
  ];
}

/** The last picture of the film before `second`, or the `area` of it, with the picture `cover` over the address of a link. */
async function pictureBefore(
  second: number,
  screen: string,
  output: string,
  { area = { x: 0, y: 0, ...SCREEN }, cover }: { area?: typeof LINK; cover?: string } = {},
): Promise<string> {
  const from = Math.max(0, second - 1);
  const part = [...FILTER_THREADS, ...THREADS, '-ss', from.toFixed(3), '-t', (second - from).toFixed(3), '-i', screen];
  await run('ffmpeg', [
    '-y',
    '-v',
    'error',
    ...part,
    ...(cover ? ['-i', cover] : []),
    '-filter_complex',
    `reverse,crop=${area.width}:${area.height}:${area.x}:${area.y}${cover ? `[picture];[picture][1:v]overlay=${LINK.x}:${LINK.y}:format=gbrp` : ''}`,
    '-frames:v',
    '1',
    ...THREADS,
    output,
  ]);
  return output;
}

/**
 * Where the page has one colour: white between two pages, grey while a new window opens. Only edges are not black in the
 * filtered picture. The pointer may lie on the page, a few pixels.
 */
const EMPTY_PAGE = `crop=${SCREEN.width - 20}:${SCREEN.height - 2 * BARS - 20}:10:${2 * BARS + 10},format=gray,sobel,blackdetect=d=0.03:pic_th=0.9995:pix_th=0.02`;
/** Where a part of the screen has the blue of the browser's bars, #d3e3fd. */
const isBlue = (part: string) =>
  `crop=${part},format=gbrp,lutrgb=r='255*gt(abs(val-211),3)':g='255*gt(abs(val-227),3)':b='255*gt(abs(val-253),3)',blackdetect=d=0.03:pic_th=1:pix_th=0.05`;
/** Where the address of a link is shown, by a part of the bubble below its text. */
const LINK_SHOWN = isBlue(`60:5:20:${SCREEN.height - 8}`);
/** Where another tab is in front of the first one, by a part of the first tab above its title. */
const FIRST_TAB_BEHIND = isBlue('300:6:180:18');

/** Where the film matches, in seconds of the video. */
async function spansOf(filter: string, screen: string, begin: number, seconds: number): Promise<Span[]> {
  const part = [...FILTER_THREADS, ...THREADS, '-ss', begin.toFixed(3), '-t', seconds.toFixed(3), '-i', screen];
  const { stderr } = await run('ffmpeg', ['-nostats', ...part, '-vf', `fps=30,${filter}`, ...THREADS, '-f', 'null', '-']);
  return [...stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map(([, start, end]) => ({
    start: Number(start),
    end: Number(end),
  }));
}

/** Makes <id>.mp4, .srt, .vtt and .jpg. Returns the length of the video in seconds. */
export async function render({ entry, slots, clicks, still, screen, begin, addresses, sound, work }: Film): Promise<number> {
  const output = path.join(work, entry.id);
  const seconds = slots.at(-1)?.end ?? 0;
  // The video holds the last picture before an empty page until the next page is there.
  const empty = joinSpans(await spansOf(EMPTY_PAGE, screen, begin, seconds));
  // The first tab comes back a few pictures after the browser is told so.
  const returns = (await spansOf(FIRST_TAB_BEHIND, screen, begin, seconds)).map(({ end }) => ({ start: end - 0.2, end }));
  const bars = barsOf(addresses, [...empty, ...returns], begin, seconds);
  const pictures = await drawPictures(entry, bars, work);
  // The address of a link can hold a secret too. It fades in and out. The poster can be from before the video starts.
  const links = joinSpans(
    (await spansOf(LINK_SHOWN, screen, 0, begin + seconds)).map(({ start, end }) => ({
      start: start - begin - 0.3,
      end: end - begin + 0.3,
    })),
  );
  const covers: string[] = [];
  for (const [index, { start }] of links.entries()) {
    covers.push(await pictureBefore(begin + start, screen, path.join(work, `link-${index}.png`), { area: LINK }));
  }
  const coveredPicture = (second: number, name: string) =>
    pictureBefore(begin + second, screen, path.join(work, name), {
      cover: covers[links.findIndex(({ start, end }) => second >= start && second < end)],
    });
  const held: string[] = [];
  for (const [index, { start }] of empty.entries()) held.push(await coveredPicture(start - 0.02, `held-${index}.png`));
  const patches = [
    ...links.map(({ start, end }, index) => ({ file: covers[index] ?? '', start, end, x: LINK.x, y: LINK.y })),
    ...empty.map(({ start, end }, index) => ({ file: held[index] ?? '', start, end, x: 0, y: 0 })),
    ...bars.flatMap(({ at, tabs }, index) =>
      [ADDRESS, ...tabs.map((_, tab) => ({ x: TAB.x + tab * TAB_STEP, y: TAB.y }))].map(({ x, y }, part) => ({
        file: path.join(work, `bars-${index}-${part}.png`),
        start: index === 0 ? 0 : at,
        end: bars[index + 1]?.at ?? Number.POSITIVE_INFINITY,
        x,
        y,
      })),
    ),
  ];
  const patched = patches.map(({ start, end, x, y }, index) => {
    const during = `gte(t,${(start - 0.01).toFixed(3)})*lt(t,${(Math.min(end, seconds + 1) - 0.01).toFixed(3)})`;
    return `[film${index}][${index + 1}:v]overlay=${x}:${y}:format=gbrp:enable='${during}'[film${index + 1}]`;
  });
  const scale = WINDOW.height / SCREEN.height;
  const rings = clicks.map(({ at, x, y }, index) => {
    const left = Math.round(LEFT + x * scale - RING / 2);
    const top = Math.round(MARGIN + y * scale - RING / 2);
    return [
      `[${patches.length + index + 1}:v]format=rgba,fade=t=out:st=0:d=${RING_SECONDS}:alpha=1,setpts=PTS+${(at - begin).toFixed(3)}/TB[ring${index}]`,
      `[window${index}][ring${index}]overlay=${left}:${top}:eof_action=pass:format=gbrp[window${index + 1}]`,
    ].join(';');
  });
  const first = patches.length + clicks.length + 1;
  const titleEnd = Math.min(TITLE_SECONDS, slots[0]?.end ?? 0);
  const layers = pictures.map((_, index) => {
    const start = index === 1 ? titleEnd : (slots[index]?.start ?? 0);
    const end = index === 0 ? titleEnd : (slots[index]?.end ?? 0);
    const shown = `gte(t,${start.toFixed(3)})*lt(t,${end.toFixed(3)})`;
    return `[layer${index}][${first + index}:v]overlay=format=gbrp:enable='${shown}'[layer${index + 1}]`;
  });
  const filters = [
    '[0:v]fps=30[film0]',
    ...patched,
    `[film${patches.length}]scale=${WINDOW.width}:${WINDOW.height}:flags=lanczos,pad=${FRAME.width}:${FRAME.height}:${LEFT}:${MARGIN}:0x0f1117,tpad=stop=-1:stop_mode=clone[window0]`,
    ...rings,
    `[window${clicks.length}]null[layer0]`,
    ...layers,
    `[layer${pictures.length}]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p[picture]`,
    ...(sound ? await soundFilters(first + pictures.length, sound) : []),
  ];
  // A picture needs one thread to read.
  const picture = (file: string) => ['-threads', '1', '-i', file];
  await run('ffmpeg', [
    ...['-y', '-v', 'error', ...FILTER_THREADS, ...THREADS, '-ss', begin.toFixed(3), '-i', screen],
    ...patches.flatMap(({ file }) => picture(file)),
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
    ...(sound ? [...SOUND, '-i', sound.file] : []),
    ...['-filter_complex', filters.join(';'), '-map', '[picture]'],
    ...(sound ? ['-map', '[sound]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'] : []),
    ...['-t', seconds.toFixed(3), '-r', '30', '-c:v', 'libx264', '-profile:v', 'high', '-preset', 'medium', '-crf', '18'],
    ...THREADS,
    ...['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart'],
    `${output}.mp4`,
  ]);

  if (still) await drawPoster(entry, still, await coveredPicture(still.at - begin, 'still.png'), `${output}.jpg`);
  const captions = cues(slots);
  writeFileSync(`${output}.srt`, toSrt(captions));
  writeFileSync(`${output}.vtt`, toVtt(captions));

  // The work folder can be on another file system, from which a file cannot be renamed into place.
  mkdirSync(VIDEOS, { recursive: true });
  const made = readdirSync(work).filter((name) => name.startsWith(`${entry.id}.`));
  for (const name of made) copyFileSync(path.join(work, name), path.join(VIDEOS, `${name}.part`));
  for (const name of made) renameSync(path.join(VIDEOS, `${name}.part`), path.join(VIDEOS, name));
  return seconds;
}
