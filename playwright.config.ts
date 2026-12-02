import { defineConfig, devices } from "@playwright/test";

// The app is built against a fake Supabase address (see e2e/fake.ts) and served locally.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:3199",
    ...devices["iPhone 13"],
    browserName: "chromium",
    // PW_CHROMIUM lets a machine that already has a browser installed use it
    launchOptions: process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {},
  },
  webServer: {
    command: "npx next start -p 3199",
    url: "http://localhost:3199",
    reuseExistingServer: !process.env.CI,
  },
});
