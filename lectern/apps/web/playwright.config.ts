import { defineConfig, devices } from "@playwright/test";

const port = 3000;
const baseURL = `http://localhost:${port}`;
const workerPort = 8089;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    // Participant flows are checked at 375 by 667 (build plan section 17.2).
    {
      name: "mobile",
      use: { ...devices["Desktop Chrome"], viewport: { width: 375, height: 667 }, hasTouch: true },
    },
  ],
  webServer: [
    {
      command: "pnpm dev",
      url: baseURL,
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    // The slide conversion worker, for the import tests. It needs LibreOffice
    // and Poppler on this machine (see docs/RUNBOOK.md).
    {
      command: "pnpm --filter @lectern/worker start",
      url: `http://localhost:${workerPort}/health`,
      env: { PORT: String(workerPort), WORKER_POLL_INTERVAL_MS: "500" },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
