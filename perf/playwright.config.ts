import { defineConfig, devices } from '@playwright/test';

/**
 * In-browser benchmark (`npm run perf`). Runs against a production build:
 * development mode adds a lot of React overhead and gives misleading numbers.
 */
export default defineConfig({
  testDir: '.',
  workers: 1, // one at a time, so runs don't compete for the CPU
  timeout: 180_000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    trace: 'off', // tracing snapshots the page on every action and distorts the timings
    viewport: { width: 1600, height: 1000 },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1600, height: 1000 } } }],
  webServer: {
    command: 'npx vite build --outDir perf/dist --emptyOutDir && npx vite preview --outDir perf/dist --port 4173 --strictPort',
    cwd: '..', // the project root (commands otherwise run from this folder)
    url: 'http://localhost:4173',
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
