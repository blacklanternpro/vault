import { defineConfig } from '@playwright/test'
// The gate as it is, on a build served already, with Playwright's trace as LAB_TRACE says.
export default defineConfig({
  testDir: '../e2e/perf', testMatch: '**/*.perf.ts', workers: 1, retries: 0, timeout: 180_000, reporter: 'list', outputDir: '/tmp/lab-results',
  use: { baseURL: process.env.LAB_URL, viewport: { width: 1440, height: 900 }, trace: process.env.LAB_TRACE as 'off' },
})
