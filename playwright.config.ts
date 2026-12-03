import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.FGAKIT_E2E_ORIGIN ?? "http://127.0.0.1:3100";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    { name: "firefox", use: devices["Desktop Firefox"] },
    { name: "webkit", use: devices["Desktop Safari"] },
    { name: "mobile", use: devices["iPhone 13"] },
  ],
  webServer: process.env.FGAKIT_E2E_ORIGIN ? undefined : {
    command: "npm run start -- --port 3100",
    url: baseURL,
    env: { DEMO_ORIGIN: baseURL },
  },
});
