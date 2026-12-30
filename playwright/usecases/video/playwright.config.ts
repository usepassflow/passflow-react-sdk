import { defineConfig } from '@playwright/test';
import { missingAudio, runnableFlows } from './narration';

/* The recording run of the use cases. record.sh starts it in a container, once for each surface. */
const { USECASE_ID, USECASE_SURFACE, USECASE_ORIGIN, USECASE_AUDIO, USECASE_VIDEO, USECASE_SPKI, WORKERS } = process.env;

const flows = runnableFlows().filter(({ id }) => !USECASE_ID || id === USECASE_ID);
const missing = USECASE_VIDEO === 'voice' ? missingAudio(flows, USECASE_AUDIO) : [];
if (missing.length > 0) {
  console.error(`Nothing was recorded. Use --no-voice, or add what is missing:\n${missing.join('\n')}`);
  // record.sh stops at this code.
  process.exit(2);
}

/* Each worker has a screen of its own, which record.sh opened. The browser, the pointer and the camera all use it. */
process.env.DISPLAY = `:${90 + Number(process.env.TEST_PARALLEL_INDEX ?? 0)}`;

export default defineConfig({
  testDir: '../../tests/usecases',
  testMatch: flows.map(({ file }) => file),
  outputDir: '/tmp/usecase-results',
  grep: new RegExp(`@${USECASE_SURFACE}\\b`),
  fullyParallel: true,
  workers: Number(WORKERS),
  retries: 0,
  /* A flow is filmed in real time and then rendered. */
  timeout: 15 * 60_000,
  reporter: [['list'], ['./reporter.ts']],
  use: {
    baseURL: USECASE_ORIGIN,
    headless: false,
    viewport: null,
    locale: 'en-US',
    timezoneId: 'UTC',
    trace: 'off',
    launchOptions: {
      args: [
        '--disable-partial-raster',
        '--force-device-scale-factor=2',
        '--window-position=0,0',
        '--window-size=715,987',
        '--test-type',
        `--ignore-certificate-errors-spki-list=${USECASE_SPKI}`,
      ],
      ignoreDefaultArgs: ['--enable-automation', '--hide-scrollbars'],
    },
  },
  /* The helpers check this name. */
  projects: [{ name: 'usecases' }],
  webServer: {
    command: 'pnpm exec vite preview --config playwright/demo.vite.config.ts --port 443 --strictPort',
    cwd: process.cwd(),
    url: USECASE_ORIGIN,
    reuseExistingServer: false,
  },
});
