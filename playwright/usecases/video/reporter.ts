import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Reporter, TestCase, TestResult } from '@playwright/test/reporter';
import { version } from '../../../package.json';
import { runnableFlows } from './narration';
import { VIDEOS } from './render';

type Video = { id: string; title: string; section: string; surface: string; docs: string; seconds: number };

const LIST = path.join(VIDEOS, 'videos.json');

/** "05-second-factor" is "Second factor". */
export const sectionName = (folder: string): string => {
  const text = folder
    .replace(/^\d+-/, '')
    .replaceAll('-', ' ')
    .replace(/\b(sso|cli)\b/g, (word) => word.toUpperCase());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** Keeps videos.json and prints one line per video. Only this process writes the list, whatever the number of workers. */
export default class VideoReporter implements Reporter {
  printsToStdio() {
    return false;
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const report = result.attachments.find(({ name }) => name === 'video')?.body;
    if (result.status !== 'passed' || !report) return;
    const { seconds, framesPerSecond, renderSeconds } = JSON.parse(report.toString());
    const annotation = (type: string) => test.annotations.find((one) => one.type === type)?.description ?? '';
    const order = runnableFlows();
    const file = order.find(({ id }) => id === annotation('id'))?.file ?? '';
    const video: Video = {
      id: annotation('id'),
      title: test.title,
      section: sectionName(path.basename(path.dirname(file))),
      surface: test.tags.includes('@hosted') ? 'hosted' : 'sdk',
      docs: annotation('docs'),
      seconds: Math.round(seconds * 10) / 10,
    };
    const kept: Video[] = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')).flows : [];
    const videos = new Map([...kept, video].map((one) => [one.id, one]));
    const flows = order.flatMap(({ id }) => videos.get(id) ?? []);
    writeFileSync(LIST, `${JSON.stringify({ version, flows }, null, 2)}\n`);
    console.log(
      `${video.id}: ${video.seconds} s long, ${framesPerSecond.toFixed(1)} frames a second captured, rendered in ${renderSeconds.toFixed(1)} s`,
    );
  }
}
