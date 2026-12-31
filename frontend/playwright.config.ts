import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 6,
  timeout: 60_000,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, acceptDownloads: true },
  webServer: { command: "npm run start", env: { PORT: String(PORT) }, url: `http://localhost:${PORT}`, reuseExistingServer: !process.env.CI },
  projects: [
    // Uses the installed Google Chrome. Everything runs at phone size because that is the main audience.
    { name: "android", use: { ...devices["Pixel 7"], channel: "chrome" } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel: "chrome" }, testMatch: /site\.spec/ },
    { name: "iphone", use: { ...devices["iPhone 13"] } },
  ],
});
