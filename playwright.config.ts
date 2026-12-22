import { defineConfig } from '@playwright/test'

/*
 * Browser tests: `npm run e2e`. First time on a machine, install the browser
 * once with `npx playwright install chromium`.
 *
 * Two projects on one preview server (:4174):
 *   e2e        every e2e/**\/*.e2e.ts spec but the bridge races, in parallel;
 *   e2e-races  two-writers and bridge specs, never retried (`npm run e2e` runs both);
 *   perf  the speed harness, e2e/perf/*.perf.ts, one worker (`npm run perf`).
 * In CI: an HTML report and traces for failures (uploaded as artifacts), and
 * GitHub annotations.
 */

const CI = !!process.env.CI
/** Specs that race two writers over the bridge. */
const RACES = ['**/two-writers.e2e.ts', '**/bridge.e2e.ts']
// One id per run, inherited by the workers, so the perf harness can fold results across a worker restart.
process.env.PERF_RUN_ID ??= String(Date.now())

/** Another checkout testing at the same time sets its own port, so neither reuses the other's build. */
const PORT = Number(process.env.E2E_PORT ?? 4174)

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['github'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1440, height: 900 },
    trace: CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    { name: 'e2e', testMatch: '**/*.e2e.ts', testIgnore: RACES },
    // Sync races get no retry: an intermittent loss must fail the job, not pass as "flaky".
    { name: 'e2e-races', testMatch: RACES, retries: 0 },
    // 30+ timed presses per test on a 1,000-item board: slow runners need more than the default 30s.
    // Never traced: a trace copies the whole page round every key press, inside the time being measured (^ on 200 rows: 18 ms, and 83 with one).
    { name: 'perf', testMatch: 'perf/**/*.perf.ts', fullyParallel: false, retries: 0, timeout: 180_000, use: { trace: 'off' } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !CI,
    timeout: 120_000,
  },
})
