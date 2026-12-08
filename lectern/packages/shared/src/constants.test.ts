import { describe, expect, it } from "vitest";
import { APP_NAME, JOIN_CODE_LENGTH } from "./index";

describe("shared constants", () => {
  it("exposes the product name", () => {
    expect(APP_NAME).toBe("Lectern");
  });

  it("uses 6 digit join codes", () => {
    expect(JOIN_CODE_LENGTH).toBe(6);
  });
});
