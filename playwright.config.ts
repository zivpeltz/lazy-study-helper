// End-to-end tests: the built web app against the real server, with fake AI and a generated sample course.
// Run with `npm run test:e2e`. See tests/e2e/README.md.
import { defineConfig, devices } from "@playwright/test";

export const E2E_PORT = 4327;
export const E2E_DATA = ".e2e/data";

export default defineConfig({
  testDir: "tests/e2e",
  outputDir: ".e2e/results",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${E2E_PORT}` },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  webServer: {
    command: "npx vite build --logLevel warn && npx tsx tests/e2e/serve.ts",
    url: `http://localhost:${E2E_PORT}/api/courses`,
    reuseExistingServer: false,
    timeout: 120_000,
    stdout: "ignore",
  },
});
