import { defineConfig, devices } from "@playwright/test";

// The browser preview (npm run build:preview) served as static files under /fgakit/demo/, as on GitHub Pages.
// It runs the same flows as the server demo in e2e/mini-drive.spec.ts, plus e2e/preview.spec.ts.
// Set FGAKIT_PREVIEW_URL to test a deployed preview instead. Keep the trailing slash.
const baseURL = process.env.FGAKIT_PREVIEW_URL ?? "http://127.0.0.1:3200/fgakit/demo/";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  use: { baseURL, trace: "retain-on-failure" },
  projects: [
    { name: "preview-chromium", use: devices["Desktop Chrome"] },
    { name: "preview-firefox", use: devices["Desktop Firefox"] },
    { name: "preview-webkit", use: devices["Desktop Safari"] },
    { name: "preview-mobile", use: devices["iPhone 13"] },
  ],
  webServer: process.env.FGAKIT_PREVIEW_URL ? undefined : { command: "node scripts/serve-preview.mjs 3200", url: baseURL },
});
