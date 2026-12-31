import { defineConfig } from '@playwright/test';
import { runnableFlows } from './narration';

/* The recording run of the use cases. record.sh starts it in a container, once for each surface. */
const { USECASE_ID, USECASE_SURFACE, USECASE_ORIGIN, USECASE_SPKI, WORKERS } = process.env;

const flows = runnableFlows().filter(({ id }) => !USECASE_ID || id === USECASE_ID);

/* Each worker has a screen of its own, which record.sh opened. The browser, the pointer and the camera all use it. */
process.env.DISPLAY = `:${90 + Number(process.env.TEST_PARALLEL_INDEX ?? 0)}`;

export default defineConfig({
  testDir: '../../tests/usecases',
  testMatch: flows.map(({ file }) => file),
  outputDir: '/tmp/usecase-results',
  grep: new RegExp(`@${USECASE_SURFACE}\\b`),
  fullyParallel: true,
  workers: Number(WORKERS),
  /* A busy machine can make a click late. The video is written only by a try that passes. */
  retries: 1,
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
