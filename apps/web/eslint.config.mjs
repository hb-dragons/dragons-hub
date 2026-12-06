import { defineConfig, globalIgnores } from "eslint/config";
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";
import { base } from "../../eslint.config.base.mjs";

export default defineConfig([
  ...base,
  ...nextCoreWebVitals,
  ...nextTypeScript,
  globalIgnores([
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Test files are excluded from tsconfig (vitest env); skip typed linting for them.
    "src/**/*.test.{ts,tsx}",
    "vitest.config.ts",
    // Standalone Node scripts (CI checks, tooling) — plain JS/mjs, not part
    // of the app's tsconfig program, same reasoning as the test-file
    // exclusion above. Their own test file is exercised by `pnpm test`.
    "scripts/**",
  ]),
  {
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  // Ban raw `fetch` in web source: every data call must go through the shared
  // typed client. `src/lib/**` is exempt (it wraps fetch to build the client and
  // SWR fetcher); test files are exempt. The only sanctioned call-site exceptions
  // are non-JSON (blob/multipart) requests, which must carry an inline
  // eslint-disable with a reason.
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/**", "**/*.test.{ts,tsx}"],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "fetch",
          message:
            "Use the typed client: `api`/`getServerApi()` from @/lib/api(.server), or the `queries` registry from @/lib/swr-queries for SWR reads. Raw fetch is only for non-JSON (blob/multipart) and must carry an eslint-disable with a reason.",
        },
      ],
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/api",
              importNames: ["browserClient"],
              message:
                "Components use `api` or the `queries` registry, not the raw browserClient.",
            },
            {
              name: "next-intl",
              importNames: ["useFormatter"],
              message:
                "Import `useFormatter` from @/lib/use-formatter: it keeps dates in German order in every UI locale.",
            },
            {
              name: "next-intl/server",
              importNames: ["getFormatter"],
              message:
                "Import `getFormatter` from @/lib/get-formatter: it keeps dates in German order in every UI locale.",
            },
          ],
        },
      ],
    },
  },
]);
