import { execFile, spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import type { BrowserContext, Locator, Page, TestInfo } from '@playwright/test';
import { preparePage } from '../../fixture';
import type { RunnableEntry, Step } from '../entry';
import { openSecondBrowser } from '../runner';
import { shownAddress } from './address';
import {
  type Action,
  audioFiles,
  BEFORE_CLICK,
  checkNarration,
  delayFrom,
  type Move,
  movesOf,
  readNarration,
  runnableFlows,
  type Slot,
  silentWords,
  timedWords,
  timeline,
} from './narration';
import { type Address, BARS, type Click, FILTER_THREADS, render, SCREEN, type Still, THREADS } from './render';

const run = promisify(execFile);

/** The page is drawn at two screen pixels per CSS pixel, below the bars of the browser. */
const SCALE = 2;
const PAGE = { width: 715, height: 900 };

const GLIDE = 0.4;
/** How long after its word a click may fall. */
const LATEST_CLICK = 0.15;
const KEY_DELAY = 45;
const CODE_KEY_DELAY = 120;
/** Without a script, how long the result of a step stays when the step took longer than its caption. */
const LOOK = 1.5;
const LATEST_START = 1;
/** Silence before the first word, under the title card. */
const LEAD = 0.5;

/** The film being made. The browser of one worker runs one use case at a time. */
type Film = {
  surface: string;
  ownServer?: true;
  started: number;
  /** Second of the film at which the video starts. */
  begin?: number;
  visible: boolean;
  /** Runs before the first action of a first step that the video shows. */
  open?: () => Promise<void>;
  /** What is left to do in the step. */
  moves: Move[];
  clicks: Click[];
  addresses: Address[];
  typed?: Still;
};
let film: Film | undefined;
let pointer = { x: 1100, y: 1600 };
/** The open pages, the one in front last. */
let pages: Page[] = [];
/** What the step of a rehearsal does. */
let rehearsed: Action[] | undefined;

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

/** Notes what the address bar and the tabs show from now on. Each browser context has a window of its own. */
function noteAddress(): void {
  const front = pages.at(-1);
  // A new window is empty until its page comes.
  if (film && front && front.url() !== 'about:blank') {
    const { surface, ownServer } = film;
    const { host, rest } = shownAddress(front.url(), surface, ownServer);
    const open = front.context().pages();
    const tabs = open.map((page) => shownAddress(page.url(), surface).tab);
    film.addresses.push({ at: now(), host, rest, tabs, front: open.indexOf(front) });
  }
}

function toFront(page: Page): void {
  pages = [...pages.filter((other) => other !== page), page];
  noteAddress();
}

function watchPage(page: Page): void {
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) noteAddress();
  });
  page.on('close', () => {
    pages = pages.filter((other) => other !== page);
    noteAddress();
  });
  toFront(page);
}

function watchContext(context: BrowserContext): void {
  context.pages().forEach(watchPage);
  context.on('page', watchPage);
}

/** Space around the content, wide enough for the edge and the shadow of a card. */
const AROUND = 40;

/**
 * What the window shows now. The box is the content of the page, or of the dialog open over it, without its empty margins.
 * The hidden input of a code field is wider than the field, so it does not count.
 */
async function stillOf(page: Page): Promise<Still> {
  const at = now();
  const content = (await page.getByRole('dialog').count()) > 0 ? page.getByRole('dialog') : page.locator('main');
  const boxes = await content.locator(':not(:has(*)):not([data-input-otp])').evaluateAll((elements) =>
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
async function typeInto(
  field: Locator,
  text: string,
  type: Locator['pressSequentially'],
  delay: number,
  isCode = false,
): Promise<void> {
  await type.call(field, text.slice(0, -1), { delay });
  await sleep(delay);
  const almost = film && (await stillOf(field.page()));
  await type.call(field, text.slice(-1));
  await sleep(100);
  if (film) film.typed = !isCode && (await field.isVisible()) ? await stillOf(field.page()) : almost;
}

/** Moves the pointer to the element. On a wide one it stops at the right, so it covers no text. */
async function pointAt(
  locator: Locator,
  click: Locator['click'],
  { at }: Move,
  options: Parameters<Locator['click']>[0] = {},
  right = 0.93,
): Promise<void> {
  const second = at === undefined ? 0 : (film?.begin ?? 0) + at;
  await until(second - BEFORE_CLICK);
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
  await until(second);
  const late = now() - second;
  if (at !== undefined && late > LATEST_CLICK) {
    throw new Error(`The click on ${locator} came ${late.toFixed(2)} s after its word; move the word`);
  }
  film.clicks.push({ at: now(), ...pointer });
}

let watched = false;

/** Watches the pages of a second browser too: a use case opens it in the same Chromium. */
function watchBrowser(page: Page): void {
  watchContext(page.context());
  const browser = page.context().browser();
  if (watched || !browser) return;
  watched = true;
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    watchContext(context);
    return context;
  };
}

/** What the film wants of the next action, or undefined when nobody sees it. */
async function nextMove(action: Action): Promise<Move | undefined> {
  rehearsed?.push(action);
  await film?.open?.();
  return film?.visible ? (film.moves.shift() ?? action) : undefined;
}

let patched = false;

/** While the window is in the picture, the actions of every locator are those of a person with a mouse and a keyboard. */
function showActions(page: Page): void {
  if (patched) return;
  patched = true;
  const actions: Locator = Object.getPrototypeOf(page.locator('body'));
  const { click, fill, pressSequentially, selectOption } = actions;
  const front: Page = Object.getPrototypeOf(page);
  const { bringToFront } = front;
  front.bringToFront = async function (this: Page) {
    await bringToFront.call(this);
    toFront(this);
  };
  const clickInto = async (field: Locator, move: Move) => {
    // Left of the button that some fields have at their right end.
    await pointAt(field, click, move, {}, 0.85);
    await click.call(field);
    await sleep(100);
  };
  actions.click = async function (this: Locator, options) {
    const move = await nextMove({});
    if (move) await pointAt(this, click, move, options);
    return click.call(this, options);
  };
  actions.fill = async function (this: Locator, value, options) {
    const move = await nextMove({ keys: value.length, delay: KEY_DELAY });
    if (!move) {
      await fill.call(this, value, options);
      if (film && value !== '') {
        await sleep(100);
        film.typed = await stillOf(this.page());
      }
      return;
    }
    await clickInto(this, move);
    if (value === '' || (await this.inputValue()) !== '') await fill.call(this, '', options);
    if (value !== '') await typeInto(this, value, pressSequentially, move.delay ?? KEY_DELAY);
  };
  actions.pressSequentially = async function (this: Locator, text, options) {
    const move = await nextMove({ keys: text.length, delay: CODE_KEY_DELAY });
    if (!move) return pressSequentially.call(this, text, options);
    await clickInto(this, move);
    await typeInto(this, text, pressSequentially, move.delay ?? CODE_KEY_DELAY, true);
  };
  actions.selectOption = async function (this: Locator, ...args) {
    const move = await nextMove({});
    if (move) await pointAt(this, click, move);
    return selectOption.apply(this, args);
  } as Locator['selectOption'];
}

/** Runs the use case once in another window, before the film, to know what each step does. */
async function rehearse(entry: RunnableEntry, page: Page): Promise<Action[][]> {
  const stage = await openSecondBrowser(page);
  await preparePage(stage);
  await entry.mocks(stage, entry.config);
  const steps: Action[][] = [];
  for (const step of entry.steps) {
    rehearsed = [];
    steps.push(rehearsed);
    await step.run(stage);
  }
  rehearsed = undefined;
  await stage.context().close();
  return steps;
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

/** Starts the film of one use case, before its mocks. The runner gives it each step, then calls `finish`. */
export async function startFilm(entry: RunnableEntry, page: Page, info: TestInfo) {
  const titles = entry.steps.map((step) => step.title);
  // `info.file` is the runner's, which registers every test.
  const script = readNarration(runnableFlows().find(({ id }) => id === entry.id)?.file ?? '');
  const problems = script ? checkNarration(script, titles) : [];
  if (problems.length > 0) throw new Error(`${entry.id}: the script is wrong:\n${problems.join('\n')}`);
  const lines = script
    ? [script.opening, ...titles.map((title) => script.steps[title] ?? { say: '' }), script.closing]
    : [{ say: '' }, ...titles.map((say) => ({ say })), { say: '' }];
  const audio =
    script && process.env.USECASE_VIDEO === 'voice' ? audioFiles(script, process.env.USECASE_AUDIO ?? '') : undefined;
  const words = audio
    ? timedWords(entry.id, lines, JSON.parse(readFileSync(audio.words, 'utf8'))).map((word) => ({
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
  showActions(page);
  const isNamed = slots.some(({ namedAt }) => namedAt.length > 0);
  const moves = (isNamed ? await rehearse(entry, page) : []).map((actions, index) => {
    const { start, namedAt } = slotAt(index + 1);
    const { early, moves: own } = movesOf(`${entry.id}: step "${titles[index]}"`, actions, start, namedAt);
    slotAt(index).end -= early;
    slotAt(index + 1).start -= early;
    return own;
  });
  const work = mkdtempSync(path.join(tmpdir(), 'usecase-video-'));
  const screen = path.join(work, 'screen.mkv');
  await movePointer({ x: 1100, y: 1600 });
  const camera = await startCamera(screen);
  const clicks: Click[] = [];
  /** The screen at the end of each step. */
  const ends: Still[] = [];
  let endsOutside = false;
  film = {
    surface: entry.surface,
    ownServer: entry.ownServer,
    started: camera.start,
    visible: false,
    moves: [],
    clicks,
    addresses: [],
  };
  pages = [];
  watchBrowser(page);

  return {
    /**
     * Runs step `index` in its time and holds its result. The first step is over before the video starts, unless it acts
     * on the page and is no prerequisite: then the video starts before its first action.
     */
    step: async (index: number, act: () => ReturnType<Step['run']>): Promise<void> => {
      const made = film;
      if (!made) throw new Error('No film');
      const { start } = slotAt(index + 1);
      if (index > 0) {
        await until((made.begin ?? 0) + start);
        made.visible = true;
      } else if (!titles[0]?.startsWith('Prerequisite')) {
        made.open = async () => {
          made.open = undefined;
          await page.bringToFront();
          made.begin = now();
          await until(made.begin + start);
          made.visible = true;
        };
      }
      made.moves = moves[index] ?? [];
      const shown = (await act()) ?? page;
      made.open = undefined;
      await shown.bringToFront();
      made.begin ??= now();
      const { begin } = made;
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
      endsOutside = await shown
        .getByRole('heading', { name: /^You're signed in/ })
        .or(shown.getByText(/^Connected as /))
        .first()
        .isVisible();
    },
    /** Ends the film and makes the files of the video. */
    finish: async (): Promise<void> => {
      // Many flows end on the same signed-in page, or on a client's, which says nothing about the flow.
      const still = film?.typed ?? (endsOutside ? ends.at(-2) : undefined) ?? ends.at(-1);
      const { begin = 0, addresses = [] } = film ?? {};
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
        addresses,
        sound: audio && { file: audio.sound, lead: LEAD },
        work,
      });
      rmSync(work, { recursive: true });
      const report = { seconds, framesPerSecond: frames / filmed, renderSeconds: (Date.now() - started) / 1000 };
      await info.attach('video', { body: JSON.stringify(report), contentType: 'application/json' });
    },
  };
}
