import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Integration tests against the local Supabase stack (`pnpm db:start`, then
// `pnpm env:local`). They create and remove their own users and rows.
try {
  process.loadEnvFile(fileURLToPath(new URL(".env.local", import.meta.url)));
} catch {
  // No .env.local: the variables must come from the real environment.
}

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["tests/db/**/*.test.ts"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
