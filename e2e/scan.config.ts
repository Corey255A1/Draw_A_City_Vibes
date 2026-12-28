import { defineConfig } from '@playwright/test';

process.env.SCAN_DEV = '1';

/** Scanner and print page only: `npx playwright test -c e2e/scan.config.ts` */
export default defineConfig({
  testDir: '.', testMatch: 'scan*.spec.ts', timeout: 180_000, workers: 1,
  outputDir: '../test-results/scan',
  use: { launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }, baseURL: process.env.SCAN_URL ?? 'http://localhost:5182' },
  webServer: process.env.SCAN_URL ? undefined : { command: 'npx vite --port 5182 --strictPort', url: 'http://localhost:5182/print.html', cwd: '..', env: { DEV_HTTP: '1', DATA_DIR: 'test-results/scan-data' } },
});
