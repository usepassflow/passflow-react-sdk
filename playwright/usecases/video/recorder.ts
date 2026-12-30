import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import type { RunnableEntry, Step } from '../entry';
import {
  audioFiles,
  checkNarration,
  delayFrom,
  readNarration,
  runnableFlows,
  type Slot,
  silentWords,
  timeline,
} from './narration';
import { type Click, FILTER_THREADS, render, SCREEN, type Span, type Still, THREADS } from './render';

const run = promisify(execFile);

/** The page is drawn at two screen pixels per CSS pixel, below the bars of the browser. */
const SCALE = 2;
const PAGE = { width: 715, height: 900 };
const BARS = SCREEN.height / SCALE - PAGE.height;

const GLIDE = 0.4;
/** From the start of a step to its first click: the glide, and the wait until the element can be clicked. */
const BEFORE_CLICK = 0.7;
const KEY_DELAY = 45;
const CODE_KEY_DELAY = 120;
/** Without a script, how long the result of a step stays when the step took longer than its caption. */
const LOOK = 1.5;
const LATEST_START = 1;
/** How long before a landing its address may show, and how long after the clean address the old one may still show. */
const BEFORE_LANDING = 0.15;
const AFTER_LANDING = 0.4;
/** Silence before the first word, under the title card. */
const LEAD = 0.5;

/** The film being made, its times in seconds of the film. The browser of one worker runs one use case at a time. */
type Film = {
  started: number;
  visible: boolean;
  clickAt?: number;
  clicks: Click[];
  typed?: Still;
  /** The last click or key. What it causes cannot show before it. */
  acted: number;
  /** When the address bar shows a token. A span without an end is still open. */
  tokens: { page: Page; start: number; end?: number }[];
};
let film: Film | undefined;
let pointer = { x: 1100, y: 1600 };

const now = () => (Date.now() - (film?.started ?? 0)) / 1000;
const until = async (seconds: number) => {
  if (seconds > now()) await sleep((seconds - now()) * 1000);
};

const movePointer = async (to: typeof pointer) => {
  const from = pointer;
  const frames = Math.round(GLIDE * 60);
  const moves = Array.from({ length: frames }, (_, index) => {
    const t = (index + 1) / frames;
    const eased = t * t * (3 - 2 * t);
    const at = (a: number, b: number) => String(Math.round(a + (b - a) * eased));
    return ['mousemove', at(from.x, to.x), at(from.y, to.y), 'sleep', String(1 / 60)];
  });
  await run('xdotool', moves.flat());
  pointer = to;
};

const TOKEN_NAMES = ['access_token', 'id_token', 'refresh_token'];
const showsToken = (address: string) => new RegExp(`[#?&](${TOKEN_NAMES.join('|')})=`).test(address);

/** Notes from when until when the address bar of the page shows a token. */
function watchPage(page: Page): void {
  let asked: { address: string; at: number } | undefined;
  const open = () => film?.tokens.find((span) => span.page === page && span.end === undefined);
  const close = () => {
    const span = open();
    if (span) span.end = now() + AFTER_LANDING;
  };
  const landed = (address: string) => {
    if (!showsToken(address)) close();
    else if (film && !open()) {
      // The request comes before the address bar changes, the news of the navigation may come after it.
      const from = asked?.address === address.replace(/#.*/, '') ? asked.at : now() - BEFORE_LANDING;
      film.tokens.push({ page, start: Math.max(from - BEFORE_LANDING, film.acted) });
    }
    asked = undefined;
  };
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      asked = { address: request.url().replace(/#.*/, ''), at: now() };
    }
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) landed(frame.url());
  });
  page.on('close', close);
  landed(page.url());
}

function watchContext(context: BrowserContext): void {
  context.pages().forEach(watchPage);
  context.on('page', watchPage);
}

/** Takes the tokens out of the address of every page, and waits until no address bar shows one. */
async function cleanAddresses(): Promise<void> {
  const landings = film?.tokens.filter(({ end }) => end === undefined) ?? [];
  for (const { page } of landings) {
    await page.evaluate((names) => {
      const address = new URL(location.href);
      for (const name of names) address.searchParams.delete(name);
      if (names.some((name) => new URLSearchParams(address.hash.slice(1)).has(name))) address.hash = '';
      history.replaceState(history.state, '', address.href.replace(/#$/, ''));
    }, TOKEN_NAMES);
  }
  await until(Math.max(0, ...(film?.tokens.map(({ end = 0 }) => end) ?? [])));
}

/** Space around the content, wide enough for the edge and the shadow of a card. */
const AROUND = 40;

/**
 * What the window shows now. The box is the content of the page without its empty margins. The hidden input of a code
 * field is wider than the field, so it does not count.
 */
async function stillOf(page: Page): Promise<Still> {
  const at = now();
  const boxes = await page.locator('main :not(:has(*)):not([data-input-otp])').evaluateAll((elements) =>
    elements.flatMap((element) => {
      const { left, top, right, bottom } = element.getBoundingClientRect();
      // Text for screen readers only is one pixel large.
      return right - left > 1 && bottom - top > 1 ? [{ left, top, right, bottom }] : [];
    }),
  );
  const whole = boxes.length === 0;
  const left = whole ? 0 : Math.max(Math.min(...boxes.map((box) => box.left)) - AROUND, 0);
  const top = whole ? 0 : Math.max(Math.min(...boxes.map((box) => box.top)) - AROUND, 0);
  const right = whole ? PAGE.width : Math.min(Math.max(...boxes.map((box) => box.right)) + AROUND, PAGE.width);
  const bottom = whole ? PAGE.height : Math.min(Math.max(...boxes.map((box) => box.bottom)) + AROUND, PAGE.height);
  return { at, x: SCALE * left, y: SCALE * (BARS + top), width: SCALE * (right - left), height: SCALE * (bottom - top) };
}

/** Types into a field and remembers the filled screen for the poster. A code can send itself on its last digit. */
async function typeInto(field: Locator, text: string, type: Locator['pressSequentially'], delay: number): Promise<void> {
  await type.call(field, text.slice(0, -1), { delay });
  await sleep(delay);
  const almost = film && (await stillOf(field.page()));
  if (film) film.acted = now();
  await type.call(field, text.slice(-1));
  await sleep(150);
  if (film) film.typed = delay === KEY_DELAY && (await field.isVisible()) ? await stillOf(field.page()) : almost;
}

/** Moves the pointer to the element. On a wide one it stops at the right, so it covers no text. */
async function pointAt(
  locator: Locator,
  click: Locator['click'],
  options: Parameters<Locator['click']>[0] = {},
  right = 0.93,
): Promise<void> {
  await locator.page().bringToFront();
  // A trial waits until the element can be clicked and scrolls it into view.
  await click.call(locator, { ...options, trial: true });
  const box = await locator.boundingBox();
  if (!film || !box) throw new Error(`No place on the screen for ${locator}`);
  const wide = box.width > 150;
  const place = options.position ?? { x: box.width * (wide ? right : 0.5), y: box.height * (wide ? 0.6 : 0.5) };
  const inside = (value: number, size: number) => Math.min(Math.max(value, 2), size - 2);
  await movePointer({
    x: Math.round(SCALE * inside(box.x + place.x, PAGE.width)),
    y: Math.round(SCALE * (BARS + inside(box.y + place.y, PAGE.height))),
  });
  if (film.clickAt !== undefined) await until(film.clickAt);
  film.clickAt = undefined;
  film.acted = now();
  film.clicks.push({ at: film.acted, ...pointer });
}

let patched = false;

/** Watches the pages of a second browser too: a use case opens it in the same Chromium. */
function watchBrowser(page: Page): void {
  watchContext(page.context());
  const browser = page.context().browser();
  if (patched || !browser) return;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    watchContext(context);
    return context;
  };
}

/** While the window is in the picture, the actions of every locator are those of a person with a mouse and a keyboard. */
function showActions(page: Page): void {
  if (patched) return;
  patched = true;
  const actions: Locator = Object.getPrototypeOf(page.locator('body'));
  const { click, fill, pressSequentially, selectOption } = actions;
  const clickInto = async (field: Locator) => {
    // Left of the button that some fields have at their right end.
    await pointAt(field, click, {}, 0.85);
    await click.call(field);
    await sleep(150);
  };
  actions.click = async function (this: Locator, options) {
    if (film?.visible) await pointAt(this, click, options);
    return click.call(this, options);
  };
  actions.fill = async function (this: Locator, value, options) {
    if (!film?.visible) {
      await fill.call(this, value, options);
      if (film && value !== '') {
        await sleep(100);
        film.typed = await stillOf(this.page());
      }
      return;
    }
    await clickInto(this);
    if (value === '' || (await this.inputValue()) !== '') await fill.call(this, '', options);
    if (value !== '') await typeInto(this, value, pressSequentially, KEY_DELAY);
  };
  actions.pressSequentially = async function (this: Locator, text, options) {
    if (!film?.visible) return pressSequentially.call(this, text, options);
    await clickInto(this);
    await typeInto(this, text, pressSequentially, CODE_KEY_DELAY);
  };
  actions.selectOption = async function (this: Locator, ...args) {
    if (film?.visible) await pointAt(this, click);
    return selectOption.apply(this, args);
  } as Locator['selectOption'];
}

/** Films the screen. Resolves when the first picture is taken, with the time of it. */
async function startCamera(file: string) {
  const camera = spawn(
    'ffmpeg',
    [
      ...['-y', ...FILTER_THREADS, '-nostats', '-progress', 'pipe:1'],
      ...['-f', 'x11grab', '-framerate', '30', '-draw_mouse', '1', '-video_size', `${SCREEN.width}x${SCREEN.height}`],
      ...['-i', process.env.DISPLAY ?? '', '-c:v', 'libx264rgb', '-preset', 'ultrafast', '-qp', '0', ...THREADS, file],
    ],
    { stdio: 'pipe' },
  );
  // A failed flow ends the worker, and the camera must not outlive it.
  const kill = () => camera.kill('SIGKILL');
  process.once('exit', kill);
  const closed = new Promise<void>((resolve) => camera.once('close', () => resolve()));
  let progress = '';
  let messages = '';
  camera.stdout.on('data', (data) => {
    progress = (progress + data).slice(-2000);
  });
  const start = await new Promise<number>((resolve, reject) => {
    camera.stderr.on('data', (data) => {
      messages = (messages + data).slice(-5000);
      const found = /start: (\d+\.\d+)/.exec(messages);
      if (found) resolve(Number(found[1]) * 1000);
    });
    camera.once('error', reject);
    camera.once('close', () => reject(new Error(`ffmpeg could not film the screen:\n${messages}`)));
  });
  return {
    start,
    /** Ends the film. Returns the number of pictures in it. */
    stop: async () => {
      camera.stdin.write('q');
      await closed;
      process.off('exit', kill);
      return Number([...progress.matchAll(/^frame=\s*(\d+)/gm)].at(-1)?.[1]);
    },
  };
}

/** Starts the film of one use case. The runner gives it each step, then calls `finish`. */
export async function startFilm(entry: RunnableEntry, page: Page, info: TestInfo) {
  const titles = entry.steps.map((step) => step.title);
  // `info.file` is the runner's, which registers every test.
  const script = readNarration(runnableFlows().find(({ id }) => id === entry.id)?.file ?? '');
  const problems = script ? checkNarration(script, titles) : [];
  if (problems.length > 0) throw new Error(`${entry.id}: the script is wrong:\n${problems.join('\n')}`);
  const lines = script
    ? [script.opening, ...titles.map((title) => script.steps[title] ?? { say: '' }), script.closing]
    : [{ say: entry.description }, ...titles.map((say) => ({ say })), { say: '' }];
  const audio =
    script && process.env.USECASE_VIDEO === 'voice' ? audioFiles(script, process.env.USECASE_AUDIO ?? '') : undefined;
  const words = audio
    ? (JSON.parse(readFileSync(audio.words, 'utf8')) as ReturnType<typeof silentWords>).map((word) => ({
        ...word,
        start: word.start + LEAD,
        end: word.end + LEAD,
      }))
    : silentWords(lines);
  let slots: Slot[] = timeline(lines, words);
  const slotAt = (index: number) => slots[index] as Slot;

  const size = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, scale: devicePixelRatio }));
  if (size.width !== PAGE.width || size.height !== PAGE.height || size.scale !== SCALE) {
    throw new Error(`${entry.id}: the page is ${size.width}x${size.height} at ${size.scale}x, not 715x900 at 2x`);
  }
  const work = mkdtempSync(path.join(tmpdir(), 'usecase-video-'));
  const screen = path.join(work, 'screen.mkv');
  await movePointer({ x: 1100, y: 1600 });
  const camera = await startCamera(screen);
  const clicks: Click[] = [];
  /** The screen at the end of each step. */
  const ends: Still[] = [];
  let endsSignedIn = false;
  film = { started: camera.start, visible: false, clicks, acted: 0, tokens: [] };
  watchBrowser(page);
  showActions(page);
  /** Second of the film at which the video starts. */
  let begin = 0;

  return {
    /** Runs step `index` in its time and holds its result. The first step is over before the video starts. */
    step: async (index: number, act: () => ReturnType<Step['run']>): Promise<void> => {
      if (!film) throw new Error('No film');
      const { start, clickAt } = slotAt(index + 1);
      if (index > 0) {
        await until(begin + (clickAt === undefined ? start : Math.max(start, clickAt - BEFORE_CLICK)));
        film.visible = true;
        film.clickAt = clickAt === undefined ? undefined : begin + clickAt;
      }
      const shown = (await act()) ?? page;
      await cleanAddresses();
      await shown.bringToFront();
      if (index === 0) begin = now();
      const late = now() - begin - slotAt(index + 1).end;
      if (!script) {
        // No voice to follow and no line to make longer, so the captions wait for the step.
        if (late + LOOK > 0) slots = delayFrom(slots, index + 1, late + LOOK);
      } else if (late > LATEST_START) {
        const next = titles[index + 1];
        const what = next === undefined ? 'the closing' : `step "${next}"`;
        throw new Error(`${entry.id}: ${what} started ${late.toFixed(1)} s after its line; make the line before it longer`);
      }
      await until(begin + slotAt(index + 1).end);
      ends.push(await stillOf(shown));
      endsSignedIn = await shown
        .getByRole('heading', { name: /^You're signed in/ })
        .first()
        .isVisible();
    },
    /** Ends the film and makes the files of the video. */
    finish: async (): Promise<void> => {
      // Many flows end on the same signed-in page, which says nothing about the flow.
      const still = film?.typed ?? (endsSignedIn ? ends.at(-2) : undefined) ?? ends.at(-1);
      const tokens: Span[] = (film?.tokens ?? []).map(({ start, end = now() }) => ({ start, end }));
      film = undefined;
      const filmed = (Date.now() - camera.start) / 1000;
      const frames = await camera.stop();
      const started = Date.now();
      const seconds = await render({
        entry,
        slots,
        clicks,
        still,
        screen,
        begin,
        tokens,
        sound: audio && { file: audio.sound, lead: LEAD },
        work,
      });
      rmSync(work, { recursive: true });
      const report = { seconds, framesPerSecond: frames / filmed, renderSeconds: (Date.now() - started) / 1000 };
      await info.attach('video', { body: JSON.stringify(report), contentType: 'application/json' });
    },
  };
}
