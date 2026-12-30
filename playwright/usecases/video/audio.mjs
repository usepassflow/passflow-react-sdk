import path from 'node:path';
import { downloadAudio, missingAudio, readNarration, runnableFlows } from './narration.ts';

/* Checks that every flow of a recording with voice has its audio: audio.mjs <folder> [--download], for the flow USECASE_ID or all. */

const [folder, download] = process.argv.slice(2);
const id = process.env.USECASE_ID;
const flows = runnableFlows(path.join(import.meta.dirname, '../../tests/usecases')).filter((flow) => !id || flow.id === id);
try {
  if (download) {
    await downloadAudio(
      flows.flatMap(({ file }) => readNarration(file) ?? []),
      folder,
    );
  }
  const missing = missingAudio(flows, folder);
  if (missing.length > 0) throw new Error(missing.join('\n'));
} catch (error) {
  console.error(`Nothing was recorded. Use --no-voice, or add what is missing:\n${error.message}`);
  process.exitCode = 2;
}
