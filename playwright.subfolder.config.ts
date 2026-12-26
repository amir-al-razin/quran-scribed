import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const base = '/quran-scribed/';
const baseURL = process.env.SUBFOLDER_BASE_URL || `http://127.0.0.1:4180${base}`;

function findInstalledChromium(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE && existsSync(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE)) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  }
  const root = join(homedir(), '.cache', 'ms-playwright');
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root)
    .filter((d) => d.startsWith('chromium-'))
    .sort()
    .reverse();
  for (const dir of dirs) {
    const candidate = join(root, dir, 'chrome-linux64', 'chrome');
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

const executablePath = findInstalledChromium();

export default defineConfig({
  testDir: './e2e-subfolder',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'subfolder',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        ...(executablePath ? { launchOptions: { executablePath } } : {}),
      },
    },
  ],
  webServer: {
    command:
      'APP_BASE=/quran-scribed/ npx vite build --outDir dist-sub --emptyOutDir && APP_BASE=/quran-scribed/ npx vite preview --outDir dist-sub --host 127.0.0.1 --port 4180 --strictPort --bypass-lock',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
