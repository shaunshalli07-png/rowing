import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Tests that run real conversions (they need `soffice` and the Poppler tools
// on the path) and, for the queue tests, the local Supabase stack
// (`pnpm db:start`, then `pnpm env:local`).
for (const file of [".env", "../web/.env.local"]) {
  try {
    process.loadEnvFile(fileURLToPath(new URL(file, import.meta.url)));
  } catch {
    // No file: the variables must come from the real environment.
  }
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.convert.test.ts", "src/**/*.queue.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
