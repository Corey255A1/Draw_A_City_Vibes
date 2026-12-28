import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: 'app*.spec.ts', // scanner tests: npx playwright test -c e2e/scan.config.ts
  outputDir: 'test-results/runs',
  timeout: 240_000,
  workers: 1, // every test renders a whole city
  use: {
    baseURL: 'http://localhost:5185',
    ignoreHTTPSErrors: true,
    // Software 3D: slow, but it draws the same picture on every machine.
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] },
  },
  // The production build and server, so tests see what people will use (and do not clash with a running dev server).
  webServer: {
    command: 'npx vite build --outDir test-results/dist --emptyOutDir && node server/index.mjs',
    env: { HTTP_PORT: '5185', HTTPS_PORT: '5189', DATA_DIR: 'test-results/server-data', DIST_DIR: 'test-results/dist' },
    url: 'http://localhost:5185/',
    timeout: 240_000,
  },
});
