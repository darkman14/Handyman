import { defineConfig, devices } from '@playwright/test';

// E2E runs against a static web export (dist) served on :8081, not the Metro dev
// server (its gzipped dev bundle takes ~25 s per page load, see BUG-0026).
// EXPO_PUBLIC_* values are baked in at export time: rebuild when .env.local changes.
// Set E2E_SKIP_BUILD=1 to reuse the existing dist.
const skipBuild = process.env.E2E_SKIP_BUILD === '1';
const serve = 'node scripts/serve-web.mjs dist 8081';

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e/artifacts',
  use: {
    baseURL: 'http://localhost:8081',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: skipBuild ? serve : `npx expo export --platform web && ${serve}`,
    url: 'http://localhost:8081',
    reuseExistingServer: true,
    timeout: 300_000,
  },
});
