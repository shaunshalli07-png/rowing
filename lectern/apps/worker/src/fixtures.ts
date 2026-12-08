import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Test fixtures, built by scripts/make-fixtures.py.
export const fixturePath = (name: string): string =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

export const fixture = (name: string): Buffer => readFileSync(fixturePath(name));
