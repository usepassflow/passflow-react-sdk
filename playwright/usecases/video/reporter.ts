import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { version } from '../../../package.json';
import { runnableFlows } from './narration';
import { VIDEOS } from './render';

type Video = {
  id: string;
  title: string;
  section: string;
  surface: string;
  docs: string;
  summary: string;
  docsSection?: string;
  hiddenFromDocs: boolean;
  seconds: number;
};

const LIST = path.join(VIDEOS, 'videos.json');

/** "05-second-factor" is "Second factor". */
export const sectionName = (folder: string): string => {
  const text = folder
    .replace(/^\d+-/, '')
    .replaceAll('-', ' ')
    .replace(/\b(sso|cli)\b/g, (word) => word.toUpperCase());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** What videos.json holds for one flow. `file` is its use case file. */
export const listEntry = (test: Pick<TestCase, 'title' | 'tags' | 'annotations'>, file: string, seconds: number): Video => {
  const annotation = (type: string) => test.annotations.find((one) => one.type === type)?.description ?? '';
  const docsSection = annotation('docs section');
  return {
    id: annotation('id'),
    title: test.title,
    section: sectionName(path.basename(path.dirname(file))),
    surface: test.tags.includes('@hosted') ? 'hosted' : 'sdk',
    docs: annotation('docs'),
    summary: annotation('summary'),
    ...(docsSection ? { docsSection } : {}),
    hiddenFromDocs: test.annotations.some(({ type }) => type === 'hidden from docs'),
    seconds: Math.round(seconds * 10) / 10,
  };
};

/** The rows of videos.json with the new one, in the order of `ids`. */
export const mergeRows = (kept: Video[], row: Video, ids: string[]): Video[] => {
  // A row without a summary is from before hiddenFromDocs, so it could show a hidden flow in the docs.
  const rows = new Map([...kept.filter(({ summary }) => summary), row].map((one) => [one.id, one]));
  return ids.flatMap((id) => rows.get(id) ?? []);
};

/** The line of the log for a flow that passed only on its second try. `first` is the error of the first one. */
export const secondTry = (id: string, first = 'no error'): string =>
  `${id}: needed a second try. The first one: ${stripVTControlCharacters(first).split('\n')[0]}`;

/** Keeps videos.json and prints one line per video. Only this process writes the list, whatever the number of workers. */
export default class VideoReporter implements Reporter {
  printsToStdio() {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const report = result.attachments.find(({ name }) => name === 'video')?.body;
    if (result.status !== 'passed' || !report) return;
    const { seconds, framesPerSecond, renderSeconds } = JSON.parse(report.toString());
    const order = runnableFlows();
    const flowId = test.annotations.find(({ type }) => type === 'id')?.description;
    const video = listEntry(test, order.find(({ id }) => id === flowId)?.file ?? '', seconds);
    const kept: Video[] = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')).flows : [];
    const ids = order.map(({ id }) => id);
    const flows = mergeRows(kept, video, ids);
    writeFileSync(LIST, `${JSON.stringify({ version, flows }, null, 2)}\n`);
    console.log(
      `${video.id}: ${video.seconds} s long, ${framesPerSecond.toFixed(1)} frames a second captured, rendered in ${renderSeconds.toFixed(1)} s`,
    );
    if (result.retry > 0) console.log(secondTry(video.id, test.results[0]?.error?.message));
  }
}
