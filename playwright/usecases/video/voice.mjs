import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  audioFiles,
  audioKey,
  checkNarration,
  downloadAudio,
  hasAudio,
  linesOf,
  readNarration,
  runnableFlows,
  spokenText,
  VOICE,
  wordsOf,
} from './narration.ts';
import { judgeTake, RATE, readSound, writeFlac } from './take.mjs';

/* Makes the audio of narration scripts with ElevenLabs, on a machine with the API key and ffmpeg. */

const USAGE = 'pnpm usecases:voice <id>... [--dry-run] [--max-credits <n>] [--audio <dir>]';
const SERVICE = 'https://api.elevenlabs.io/v1';
/** The takes of a script. */
const NUMBERS = [1, 2, 3, 4];
const HEARING = { model_id: 'scribe_v2', language_code: 'en', timestamps_granularity: 'word', tag_audio_events: 'true' };
/**
 * A character of text costs one credit. No price in credits is published for speech recognition, so this one follows from
 * the prices in dollars, 0.08 for 1000 characters and 0.20 for an hour: https://elevenlabs.io/pricing/api
 * The web app takes about `dearestMinute`.
 */
const CREDITS = { character: 1, minute: 42, dearestMinute: 330 };
const CHARACTERS_PER_MINUTE = 800;
const USECASES = path.join(import.meta.dirname, '../../tests/usecases');
/** Ignored by git, like the takes in it. */
const FOLDER = path.join(import.meta.dirname, '../../audio');

/** The credits of `takes` takes of a script: the text, and the speech recognition of each take. */
export function creditsOf(text, takes) {
  const minutes = text.length / CHARACTERS_PER_MINUTE;
  return { text: text.length * CREDITS.character * takes, checks: Math.ceil(minutes * CREDITS.minute * takes) };
}

function readOptions(args) {
  const options = { ids: [], dryRun: false, limit: Number.POSITIVE_INFINITY, folder: FOLDER };
  const rest = [...args];
  while (rest.length > 0) {
    const arg = rest.shift();
    if (arg === '--dry-run') options.dryRun = true;
    else if (arg === '--max-credits') options.limit = Number.parseInt(rest.shift(), 10);
    else if (arg === '--audio') options.folder = rest.shift();
    else if (arg.startsWith('-')) throw new Error(`Unknown option ${arg}\n${USAGE}`);
    else options.ids.push(arg);
  }
  if (options.ids.length === 0 || Number.isNaN(options.limit) || !options.folder) throw new Error(USAGE);
  return options;
}

/** Calls the service. The key goes nowhere but into the header: not to another address, not into an error. */
function serviceOf(key, fetch) {
  return async (address, init = {}) => {
    const hide = (text) => String(text).replaceAll(key, '…').slice(0, 300);
    const what = address.split('?')[0];
    let status;
    let body;
    try {
      const headers = { ...init.headers, 'xi-api-key': key };
      const signal = AbortSignal.timeout(600_000);
      const response = await fetch(`${SERVICE}${address}`, { ...init, headers, signal, redirect: 'error' });
      status = response.status;
      body = await response.text();
    } catch (error) {
      throw new Error(`ElevenLabs did not answer ${what}: ${hide(error.message)}`);
    }
    if (status !== 200) throw new Error(`ElevenLabs answered ${what} with ${status}: ${hide(body)}`);
    return JSON.parse(body);
  };
}

/** The credits the account has used, or undefined when the key may not read them. */
const usedCredits = (service) =>
  service('/user/subscription').then(
    ({ character_count }) => character_count,
    () => undefined,
  );

/**
 * Keeps the purchases of a run under `limit`, given the credits used before it. The next take may cost as much as the
 * dearest so far. The account may show a take late, so one that it does not show in full counts at the highest price.
 */
export function budgetOf(service, limit, before, log) {
  let last = before;
  let used = 0;
  let dearest = 0;
  let takes = 0;
  let open = true;
  return {
    mayBuy() {
      if (open && used + dearest > limit) {
        open = false;
        log(`Stopped for --max-credits ${limit}: ${used} credits used, ${takes} takes bought`);
      }
      return open;
    },
    async count(characters, minutes) {
      if (limit === Number.POSITIVE_INFINITY) return;
      takes++;
      const highest = characters * CREDITS.character + Math.ceil(minutes * CREDITS.dearestMinute);
      const reading = await usedCredits(service);
      // The speech check costs something too, so the characters alone are not the whole take.
      const cost = reading - last > characters * CREDITS.character ? reading - last : highest;
      dearest = Math.max(dearest, cost);
      used = Math.max(used + cost, (reading ?? before) - before);
      last = reading ?? last;
      if (reading === undefined) {
        open = false;
        log(`Stopped, the used credits are not readable any more: about ${used} credits used, ${takes} takes bought`);
      }
    },
  };
}

/** Buys one take: the sound, and the words the speech recognition hears in it. What is in `folder` is not bought again. */
async function buyTake(service, text, folder, number) {
  const sound = path.join(folder, `take-${number}.mp3`);
  const words = path.join(folder, `take-${number}.json`);
  if (!existsSync(sound)) {
    const answer = await service(`/text-to-speech/${VOICE.id}/with-timestamps?output_format=${VOICE.format}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, model_id: VOICE.model, voice_settings: VOICE.settings }),
    });
    if (!answer.audio_base64) throw new Error('ElevenLabs answered without a sound');
    writeFileSync(sound, Buffer.from(answer.audio_base64, 'base64'));
  }
  if (!existsSync(words)) {
    const form = new FormData();
    for (const [name, value] of Object.entries(HEARING)) form.set(name, value);
    form.set('file', new Blob([readFileSync(sound)]), path.basename(sound));
    const answer = await service('/speech-to-text', { method: 'POST', body: form });
    if (!Array.isArray(answer.words)) throw new Error('ElevenLabs answered without words');
    writeFileSync(words, JSON.stringify(answer.words));
  }
  return { sound, heard: JSON.parse(readFileSync(words, 'utf8')) };
}

/** Makes the takes of one script and stores the liveliest that passes. Returns false when none does. */
async function voiceScript({ id, script, takesFolder }, { service, budget, folder, log }) {
  const words = linesOf(script).flatMap(({ say }) => wordsOf(say));
  mkdirSync(takesFolder, { recursive: true });
  const text = spokenText(script);
  let best;
  for (const number of NUMBERS) {
    const isBought = existsSync(path.join(takesFolder, `take-${number}.json`));
    if (!isBought && !budget.mayBuy()) continue;
    const { sound: file, heard } = await buyTake(service, text, takesFolder, number);
    const sound = readSound(file);
    if (!isBought) await budget.count(text.length, sound.samples.length / RATE / 60);
    const take = judgeTake(sound, words, heard);
    const pitch = take.pitch ? `${take.pitch.hertz} Hz, change ${take.pitch.change.toFixed(2)}` : '';
    log(`${id}: take ${number}: ${take.problems.length === 0 ? `passed, ${pitch}` : take.problems.join('; ')}`);
    if (take.problems.length === 0 && !(best?.pitch.change >= take.pitch.change)) best = { ...take, number };
  }
  if (!existsSync(path.join(takesFolder, 'take-1.json'))) {
    log(`${id}: no take bought`);
    return false;
  }
  if (!best) {
    log(`${id}: no take passed. They are in ${takesFolder}. Change the marked text, or delete the folder to buy new ones.`);
    return false;
  }
  const files = audioFiles(script, folder);
  writeFlac(files.sound, best.samples);
  writeFileSync(files.words, JSON.stringify(words.map((word, index) => ({ word, ...best.times[index] }))));
  log(`${id}: kept take ${best.number}: ${files.sound}`);
  return true;
}

/** The whole command. Returns its exit code. */
export async function main(args, { env = process.env, fetch = globalThis.fetch, log = console.log, usecases = USECASES } = {}) {
  const { ids, dryRun, limit, folder } = readOptions(args);
  const flows = runnableFlows(usecases);
  const scripts = ids.map((id) => {
    const flow = flows.find((one) => one.id === id);
    if (!flow) throw new Error(`No use case has the id ${id}`);
    const script = readNarration(flow.file);
    if (!script) throw new Error(`${id}: no script`);
    const problems = checkNarration(script);
    if (problems.length > 0) throw new Error(`${id}: the script is wrong:\n${problems.join('\n')}`);
    return { id, script };
  });
  await downloadAudio(
    scripts.map(({ script }) => script),
    folder,
    fetch,
  );
  const wanted = scripts
    .filter(({ script }) => !hasAudio(script, folder))
    .map((one) => ({ ...one, takesFolder: path.join(folder, 'takes', audioKey(one.script)) }));
  let total = 0;
  for (const { id, script, takesFolder } of wanted) {
    const takes = NUMBERS.filter((number) => !existsSync(path.join(takesFolder, `take-${number}.json`))).length;
    const { text, checks } = creditsOf(spokenText(script), takes);
    total += text + checks;
    log(`${id}: ${takes} takes, ${text} credits for the text and about ${checks} for the speech checks`);
  }
  log(`${wanted.length} of ${scripts.length} scripts have no audio: about ${total} credits`);
  if (dryRun || wanted.length === 0) return 0;
  if (total > limit) {
    log(`That is over --max-credits ${limit}. Nothing was sent.`);
    return 1;
  }
  const key = env.ELEVENLABS_API_KEY?.trim();
  // An error about a header would show a key that cannot be one.
  if (!/^[!-~]+$/.test(key ?? '')) throw new Error('ELEVENLABS_API_KEY is not set, or is no key');
  const service = serviceOf(key, fetch);
  const before = await usedCredits(service);
  if (before === undefined && limit !== Number.POSITIVE_INFINITY) {
    throw new Error('The used credits are not readable, so --max-credits cannot be kept. Nothing was bought.');
  }
  const budget = budgetOf(service, limit, before, log);
  let failed = 0;
  try {
    for (const one of wanted) {
      if (!(await voiceScript(one, { service, budget, folder, log }))) failed++;
    }
  } finally {
    const after = await usedCredits(service);
    log(`Credits used: ${before === undefined || after === undefined ? 'not readable' : after - before}`);
  }
  return failed > 0 ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
