import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated / report dirs:
    "coverage/**",
    "playwright-report/**",
    "test-results/**",
    // Agent worktrees: full checkouts of this repo nested inside it. Local
    // only (git-ignored, so CI never sees them), but linting them reports
    // every file twice and buries real findings under thousands of dupes.
    ".claude/worktrees/**",
  ]),
]);

export default eslintConfig;
