import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  reporter: [['list']],
  use: { ...devices['Pixel 7'], locale: 'de-DE', baseURL: 'http://localhost:4173/lv-generator/' },
  webServer: { command: 'npm run preview', url: 'http://localhost:4173/lv-generator/', reuseExistingServer: !process.env.CI },
});
