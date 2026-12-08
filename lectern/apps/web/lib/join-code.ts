import { JOIN_CODE_LENGTH } from "@lectern/shared";

// Turns what a participant typed ("123 456", " 123456 ") into a join code,
// or null when it cannot be one. Codes never start with 0.
export function normaliseJoinCode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  const valid = new RegExp(`^[1-9][0-9]{${JOIN_CODE_LENGTH - 1}}$`).test(digits);
  return valid ? digits : null;
}
