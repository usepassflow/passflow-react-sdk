import { defineConfig, devices } from '@playwright/test';

/**
 * Read environment variables from file.
 * https://github.com/motdotla/dotenv
 */
// require('dotenv').config();

const demoServer = {
  command:
    'pnpm exec vite build --config playwright/demo.vite.config.ts --mode development --logLevel warn && pnpm exec vite preview --config playwright/demo.vite.config.ts --port 5173 --strictPort',
  cwd: process.cwd(),
  env: { NODE_ENV: 'development' },
  url: 'http://localhost:5173',
  reuseExistingServer: false,
  timeout: 120_000,
};

const storybookServer = {
  // The built catalog: a cold dev Storybook transforms modules while tests wait for
  // them, and can reload a page under a test. Never 6006 or 6007: another project on
  // this machine serves its own Storybook on those ports. 6107 belongs to this package alone.
  command: 'pnpm build-storybook --quiet && pnpm exec vite preview --outDir storybook-static --port 6107 --strictPort',
  cwd: process.cwd(),
  url: 'http://localhost:6107',
  reuseExistingServer: false,
  timeout: 120_000,
};

const chromiumProject = {
  name: 'chromium',
  testIgnore: '**/usecases/**',
  use: { ...devices['Desktop Chrome'] },
};

/* The sign-in use cases: see playwright/usecases/README.md. */
const usecasesProject = {
  name: 'usecases',
  testDir: './tests/usecases',
  testMatch: /\.usecase\.ts$/,
  use: { ...devices['Desktop Chrome'], locale: 'en-US', timezoneId: 'UTC', viewport: { width: 715, height: 900 } },
};

/* `pnpm usecases` opens only use cases, which never use Storybook: skip its build and hide the specs that need it. */
const usecasesOnly = Boolean(process.env.USECASES_ONLY);

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './tests',
  snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}{ext}',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Tests share no state: every backend call is mocked per page and both web servers
   * only serve static content. Four is one worker per vCPU of the CI runner. Left out, Playwright takes half the
   * processors of the host, also in a container that may use fewer: 20 workers on 8 processors missed their timeouts
   * and came close to the container's limit of 2048 threads, where Chromium's tabs crash. */
  workers: 4,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* The one place that says how pictures are compared: no pixel may differ. Playwright itself never counts pixels it
   * takes for smoothed edges, so a slightly rounder corner can still pass. */
  expect: {
    toHaveScreenshot: { maxDiffPixels: 0, threshold: 0, stylePath: './screenshots.css' },
  },
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('/')`. */
    baseURL: 'http://localhost:5173',

    /* Chromium redraws part of a page by clipping, which rounds curved edges differently from run to run. */
    launchOptions: { args: ['--disable-partial-raster'] },

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',
  },

  /* Configure projects for major browsers */
  projects: usecasesOnly ? [usecasesProject] : [chromiumProject, usecasesProject],

  /* Run the demo app and the component catalog for UI tests. Every run starts its own
   * servers, so a port held by another process fails the run instead of being tested. */
  webServer: usecasesOnly ? [demoServer] : [demoServer, storybookServer],
});
