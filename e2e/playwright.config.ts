import { defineConfig } from '@playwright/test';

// Run it through `npm run e2e`, which builds the app first
export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  outputDir: '../test-results',
  reporter: [['list'], ['html', { outputFolder: '../playwright-report', open: 'never' }]],
  // One app at a time: the test profile and the sandbox are shared
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 }
});
