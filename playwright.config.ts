import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_TEST_BASE_URL || 'http://127.0.0.1:4173';

function findInstalledBrowser(name: string, relative: string, envVar?: string): string | undefined {
  if (envVar && process.env[envVar] && existsSync(process.env[envVar]!)) return process.env[envVar];
  const root = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root)
    .filter((d) => d.startsWith(`${name}-`))
    .sort()
    .reverse();
  for (const dir of dirs) {
    const candidate = join(root, dir, relative);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const chromiumExecutable = findInstalledBrowser(
  'chromium',
  'chrome-linux64/chrome',
  'PLAYWRIGHT_CHROMIUM_EXECUTABLE'
);
const webkitExecutable = findInstalledBrowser('webkit', 'pw_run.sh', 'PLAYWRIGHT_WEBKIT_EXECUTABLE');

// Tests never ask the real server for word meanings. A test that wants some answers for it (fakeMeanings).
const noMeaningServer = ['--host-resolver-rules=MAP api.quran.com ~NOTFOUND'];

export default defineConfig({
  testDir: './e2e',
  timeout: 45000,
  expect: {
    timeout: 10000,
  },
  fullyParallel: false,
  // GitHub's machine is slow. A test that needed its second try is listed as flaky: look into each one.
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: /mobile\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 1280, height: 720 },
        launchOptions: { args: noMeaningServer, ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}) },
      },
    },
    {
      name: 'mobile-chromium',
      testMatch: /mobile\.spec\.ts/,
      use: {
        browserName: 'chromium',
        viewport: { width: 393, height: 851 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2.75,
        userAgent:
          'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
        launchOptions: { args: noMeaningServer, ...(chromiumExecutable ? { executablePath: chromiumExecutable } : {}) },
      },
    },
    {
      name: 'mobile-webkit',
      testMatch: /mobile\.spec\.ts/,
      use: {
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
        userAgent:
          'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
        ...(webkitExecutable ? { launchOptions: { executablePath: webkitExecutable } } : {}),
      },
    },
  ],
  ...(process.env.PLAYWRIGHT_TEST_BASE_URL
    ? {}
    : {
        webServer: {
          command: 'npx vite preview --host 127.0.0.1 --port 4173 --strictPort',
          url: baseURL,
          reuseExistingServer: !process.env.CI,
          timeout: 30000,
        },
      }),
});
