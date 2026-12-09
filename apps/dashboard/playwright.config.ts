import { defineConfig, devices } from "@playwright/test";

const e2ePort = process.env.CORE_E2E_PORT ?? "3100";
const e2eBaseUrl = `http://127.0.0.1:${e2ePort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: {
    baseURL: e2eBaseUrl,
    trace: process.env.CI ? "retain-on-failure" : "off",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
    },
    ...(process.env.PLAYWRIGHT_WEBKIT === "1"
      ? [
          {
            name: "webkit",
            use: {
              ...devices["Desktop Safari"],
              ...(process.env.CORE_WEBKIT_EXECUTABLE
                ? {
                    launchOptions: {
                      executablePath: process.env.CORE_WEBKIT_EXECUTABLE,
                    },
                  }
                : {}),
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: "pnpm dev --hostname 127.0.0.1",
    url: e2eBaseUrl,
    reuseExistingServer: process.env.CORE_E2E_EXTERNAL_SERVER === "1",
    timeout: 120_000,
    env: {
      NEXT_DIST_DIR: process.env.CORE_E2E_DIST_DIR ?? ".next-e2e",
      NODE_OPTIONS: "--max-old-space-size=2048",
      PORT: e2ePort,
      NEXT_PUBLIC_APP_ENV: "development",
      NEXT_PUBLIC_KEYCLOAK_ISSUER: "http://localhost:8080/realms/data-platform",
      API_BASE_URL: "http://localhost:8000",
    },
  },
});
