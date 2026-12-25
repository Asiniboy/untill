import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  timeout: 90000,
  use: {
    headless: true,
    browserName: process.env.PLAYWRIGHT_WEBKIT ? "webkit" : "chromium",
    channel: process.env.PLAYWRIGHT_WEBKIT ? undefined : "chromium",
  },
  webServer: {
    command: process.env.PLAYWRIGHT_PRODUCTION ? "npm start" : "npm run dev",
    url: "http://localhost:3000",
    reuseExistingServer: true,
    timeout: 120000,
  },
});
