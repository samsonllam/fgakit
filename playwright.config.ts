import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.FGAKIT_E2E_ORIGIN ?? "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  // playwright.preview.config.ts runs the browser preview's own checks.
  testIgnore: "preview.spec.ts",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    // README frames use a fixed, narrower viewport so the GIF stays small and readable.
    { name: "chromium", use: { ...devices["Desktop Chrome"], ...(process.env.FGAKIT_DEMO_FRAMES ? { viewport: { width: 1000, height: 820 } } : {}) } },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
    { name: "mobile", use: devices["iPhone 13"] },
  ],
  webServer: process.env.FGAKIT_E2E_ORIGIN ? undefined : {
    command: "npm run start -- --port 3100",
    url: baseURL,
    // Every test opens its own sandbox and they live for 30 minutes, so the suite needs more than the default 24.
    env: { DEMO_ORIGIN: baseURL, DEMO_CAPACITY: "200" },
  },
});
