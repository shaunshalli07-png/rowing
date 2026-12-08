import { randomInt } from "node:crypto";
import { JOIN_CODE_LENGTH } from "@lectern/shared";

// A random join code of JOIN_CODE_LENGTH digits that never starts with 0.
export function generateJoinCode(random: (min: number, max: number) => number = randomInt): string {
  const min = 10 ** (JOIN_CODE_LENGTH - 1);
  return String(random(min, min * 10));
}

export type CodeAttempt<T> =
  { ok: true; value: T } | { ok: false; collision: boolean; error: unknown };

// Tries fresh codes until one is free. `attempt` reports a collision when the
// database rejects the code as already used by a session that has not ended.
export async function withUniqueJoinCode<T>(
  attempt: (code: string) => Promise<CodeAttempt<T>>,
  options: { maxAttempts?: number; generate?: () => string } = {},
): Promise<CodeAttempt<T>> {
  const { maxAttempts = 10, generate = generateJoinCode } = options;
  let last: CodeAttempt<T> = { ok: false, collision: true, error: new Error("No attempts made") };
  for (let i = 0; i < maxAttempts; i += 1) {
    last = await attempt(generate());
    if (last.ok || !last.collision) return last;
  }
  return last;
}
