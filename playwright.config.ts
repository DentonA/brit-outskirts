import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  reporter: [["list"], ["./scripts/reporter.ts"]],
  forbidOnly: !!process.env.CI,
  use: {
    browserName: "chromium",
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
