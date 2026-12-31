import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;
const API_PORT = 8099;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 6,
  timeout: 60_000,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, acceptDownloads: true },
  webServer: [
    {
      command: "npm run start", url: `http://localhost:${PORT}`, reuseExistingServer: !process.env.CI,
      env: { PORT: String(PORT), API_URL: `http://127.0.0.1:${API_PORT}` },
    },
    {
      // The real API with an in-memory Redis and a scripted AI, so no key or money is needed.
      command: "uv run python -m tests.browser_server", cwd: "../backend",
      env: { PORT: String(API_PORT) }, url: `http://127.0.0.1:${API_PORT}/api/v1/health`, reuseExistingServer: !process.env.CI,
    },
  ],
  projects: [
    // Uses the installed Google Chrome. Everything runs at phone size because that is the main audience.
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome" }, testMatch: /site\.spec/ },
    { name: "iphone", use: { ...devices["iPhone 13"] } },
  ],
});
