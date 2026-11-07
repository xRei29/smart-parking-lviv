import { defineConfig } from "@playwright/test";

// The root .env holds DATABASE_URL and the demo passwords; the tests read them too.
try {
  process.loadEnvFile(new URL("../.env", import.meta.url));
} catch {
  // no .env file (CI passes the variables directly)
}

/**
 * End-to-end tests (PLAN section 12): sign-in, planning, parking sessions, inspector check.
 * They need the database (migrated and seeded). OSRM is optional: without it the planner falls
 * back to straight-line estimates and the tests still pass.
 *
 * Locally the installed Google Chrome is used (nothing to download). In CI run
 * `pnpm --filter @smart-parking/e2e exec playwright install --with-deps chromium` first.
 */
export default defineConfig({
  testDir: "./tests",
  // The tests share one database and change tariffs: they run one after another.
  fullyParallel: false,
  workers: 1,
  retries: process.env["CI"] ? 1 : 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: process.env["CI"] ? [["github"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: "http://localhost:5173",
    // The map needs WebGL; the software renderer works in headless browsers.
    launchOptions: { args: ["--enable-unsafe-swiftshader", "--disable-gpu-vsync"] },
    channel: process.env["CI"] ? undefined : "chrome",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "mobile", use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
  ],
  webServer: [
    {
      // The anonymous limit is raised, so repeated test runs are not throttled.
      command: "pnpm --filter @smart-parking/api start",
      url: "http://localhost:3000/health",
      env: { PLANS_RATE_LIMIT_PER_MIN: "100000" },
      reuseExistingServer: !process.env["CI"],
      timeout: 60_000,
    },
    {
      command: "pnpm --filter @smart-parking/web dev",
      url: "http://localhost:5173",
      reuseExistingServer: !process.env["CI"],
      timeout: 60_000,
    },
  ],
});
