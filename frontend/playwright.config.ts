import { defineConfig, devices } from '@playwright/test';

// Starts the API on a throw-away SQLite database and the Angular dev server (which proxies /api).
const python =
  process.env['PYTHON'] ??
  (process.platform === 'win32' ? '..\\backend\\.venv\\Scripts\\python.exe' : 'python');
const ci = !!process.env['CI'];

export default defineConfig({
  testDir: './e2e',
  // One worker: every test resets the shared demo database, and SQLite has a single writer.
  workers: 1,
  fullyParallel: false,
  retries: ci ? 1 : 0,
  forbidOnly: ci,
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: 'http://localhost:4200',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 8000`,
      cwd: '../backend',
      url: 'http://127.0.0.1:8000/api/health',
      reuseExistingServer: !ci,
      timeout: 120_000,
      env: {
        DATABASE_URL: 'sqlite+aiosqlite:///./e2e.db',
        BCRYPT_ROUNDS: '4',
        JWT_SECRET: 'e2e-only-secret-not-used-anywhere-else',
      },
    },
    {
      command: 'npx ng serve --port 4200',
      url: 'http://localhost:4200',
      reuseExistingServer: !ci,
      timeout: 240_000,
    },
  ],
});
