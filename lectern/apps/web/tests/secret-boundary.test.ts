import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// Build plan section 15: the secret key must never be reachable from a client
// component. `server-only` enforces this at build time. This test is the
// second line of defence and gives a clearer message.
const root = fileURLToPath(new URL("..", import.meta.url));
const sourceDirs = ["app", "components", "lib"];
const serverOnlyModules = [
  "@/lib/env",
  "@/lib/supabase/admin",
  "@/lib/supabase/server",
  "@/lib/auth",
];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx)$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceDirs.flatMap((dir) => sourceFiles(join(root, dir)));
const isClientFile = (source: string) => /^\s*["']use client["']/.test(source);

describe("secret key boundary", () => {
  it("finds source files to check", () => {
    expect(files.length).toBeGreaterThan(5);
    expect(files.some((file) => isClientFile(readFileSync(file, "utf8")))).toBe(true);
  });

  it("no client component mentions the secret key or imports a server only module", () => {
    const offenders: string[] = [];
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!isClientFile(source)) continue;
      const importsServerModule = serverOnlyModules.some((name) =>
        new RegExp(`from\\s+["']${name}["']`).test(source),
      );
      if (source.includes("SUPABASE_SECRET_KEY") || importsServerModule) {
        offenders.push(relative(root, file));
      }
    }
    expect(offenders).toEqual([]);
  });

  it("every file that reads the secret key is marked server only", () => {
    const offenders = files
      .filter((file) => !file.endsWith("env-schema.ts"))
      .filter((file) => {
        const source = readFileSync(file, "utf8");
        return source.includes("SUPABASE_SECRET_KEY") && !source.includes('import "server-only"');
      })
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });

  it("the secret key is never given a NEXT_PUBLIC_ name", () => {
    const offenders = files
      .filter((file) => /NEXT_PUBLIC_\w*SECRET/.test(readFileSync(file, "utf8")))
      .map((file) => relative(root, file));
    expect(offenders).toEqual([]);
  });
});
