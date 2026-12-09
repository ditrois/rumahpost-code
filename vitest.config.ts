// Integration tests (*.integration.test.ts) hit the local Postgres. Read only
// the database URLs from .env: loading the entire file would leak local demo
// switches (mock service base URLs and disabled rate limits) into unit tests.
import { config as loadDotenv } from "dotenv";
import { defaultExclude, defineConfig } from "vitest/config";
import path from "path";

const localEnv: Record<string, string> = {};
loadDotenv({ path: ".env", processEnv: localEnv, quiet: true });

for (const key of ["DATABASE_URL", "DIRECT_URL"] as const) {
  if (!process.env[key] && localEnv[key]) process.env[key] = localEnv[key];
}

const resolve = {
  alias: {
    "@": path.resolve(__dirname, "./src"),
  },
};

// Projects do not inherit `test` options from the root config, so every shared
// option has to be spread into both of them explicitly.
const sharedTest = {
  environment: "node" as const,
  setupFiles: ["./src/test/setup-env.ts"],
  // Vite resolves process.env references while transforming modules, before
  // setupFiles run. Pin production defaults here so .env demo overrides are
  // never compiled into the code under test.
  env: {
    ZERNIO_API_BASE_URL: "https://zernio.com/api/v1",
    CLOUDINARY_DELIVERY_BASE_URL: "",
    NEXT_PUBLIC_CLOUDINARY_DELIVERY_BASE_URL: "",
    NEXT_PUBLIC_CLOUDINARY_BASE_URL: "",
    RATE_LIMIT_DISABLED: "0",
    E2E_ZERNIO_MOCK: "0",
    E2E_FAKE_RENDER: "0",
    DEV_CLOUDINARY_MOCK: "0",
  },
};

const INTEGRATION_TESTS = "src/**/*.integration.test.ts";

export default defineConfig({
  resolve,
  test: {
    projects: [
      // Unit tests are pure, so they keep the default one-file-per-worker
      // parallelism.
      {
        resolve,
        test: {
          ...sharedTest,
          name: "unit",
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
          exclude: [...defaultExclude, INTEGRATION_TESTS],
        },
      },
      // Integration tests all share the one local Postgres database, and they
      // mutate rows they do not own: singleton `appSetting` keys, and
      // subscription-cron sweeps that read/write the whole table regardless of
      // which file created a row. Running two of these files at once lets one
      // file's cleanup delete rows another file is mid-assertion on, which is
      // what made the suite fail roughly one run in three. `fileParallelism:
      // false` pins this project to a single worker; Vitest then schedules it
      // as its own group that runs after the parallel unit group, so only one
      // integration file touches the database at a time.
      {
        resolve,
        test: {
          ...sharedTest,
          name: "integration",
          include: [INTEGRATION_TESTS],
          fileParallelism: false,
        },
      },
    ],
  },
});
