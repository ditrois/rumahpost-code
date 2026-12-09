// Load .env so the webServer env below and the test process (e.g.
// JOBS_SECRET for the worker-route fixture) agree on the same secrets.
import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

// Overridable so local runs can dodge unrelated dev servers squatting on
// 3000 (reuseExistingServer would silently test the wrong app). `next start`
// honors the same PORT variable. CI leaves it unset.
const port = Number(process.env.PORT ?? 3000);

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // Auth flows (bcrypt + DB) are CPU-heavy; more local workers saturate the
  // machine and cause 30s navigation timeouts.
  workers: process.env.CI ? 1 : 2,
  timeout: 60_000,
  // Server-action round trips (act → revalidatePath → RSC re-render) can
  // exceed the default 5s under parallel bcrypt/build load; assertions that
  // wait on the refreshed UI need the longer window.
  expect: { timeout: 15_000 },
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: "npm run build && npm run start",
    url: `http://localhost:${port}`,
    // Server actions call Zernio server-side (Playwright cannot intercept
    // those), so e2e points the adapter at the local mock route.
    env: {
      // The developer .env points browser uploads at a localhost mock on
      // port 3000. E2E may run on any PORT, so pin the build-time public
      // endpoints to the hosts intercepted by interceptCloudinary().
      NEXT_PUBLIC_CLOUDINARY_BASE_URL: "https://api.cloudinary.com",
      NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL:
        "https://res.cloudinary.com",
      CLOUDINARY_DELIVERY_BASE_URL: "https://res.cloudinary.com",
      E2E_ZERNIO_MOCK: "1",
      ZERNIO_API_BASE_URL: `http://localhost:${port}/api/zernio-mock`,
      // Must follow the PORT override, or the Zernio OAuth callback redirect
      // would leave the server under test.
      NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
      // Autopost worker: e2e triggers /api/jobs/process via request fixture.
      JOBS_SECRET: process.env.JOBS_SECRET ?? "e2e-jobs-secret",
      // Never spawn ffmpeg/Cloudinary in e2e — the render+upload is stubbed
      // (the golden vitest integration test covers the real render).
      E2E_FAKE_RENDER: "1",
      // The suite registers/logs in dozens of times from one IP; the
      // limiter itself is unit-tested (src/lib/__tests__/rate-limit.test.ts).
      RATE_LIMIT_DISABLED: "1",
    },
    reuseExistingServer: !process.env.CI,
    // The production build alone takes ~2-3 minutes now that public pages
    // prerender against the database.
    timeout: 300 * 1000,
  },
});
