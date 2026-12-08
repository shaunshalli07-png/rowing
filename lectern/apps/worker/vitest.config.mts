import { defineConfig } from "vitest/config";

// Unit tests: no LibreOffice, Poppler or database needed.
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    exclude: ["src/**/*.convert.test.ts", "src/**/*.queue.test.ts"],
  },
});
