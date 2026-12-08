import { describe, expect, it } from "vitest";
import { collapseWhitespace, tidyNotes } from "./text";

describe("collapseWhitespace", () => {
  it("makes one trimmed line", () => {
    expect(collapseWhitespace("  Cell \n\n  structure\t and\f function  ", 100)).toBe(
      "Cell structure and function",
    );
    expect(collapseWhitespace(" \n\f ", 100)).toBe("");
  });

  it("caps the length", () => {
    expect(collapseWhitespace("one two three", 8)).toBe("one two");
  });
});

describe("tidyNotes", () => {
  it("keeps paragraphs and tidies spacing", () => {
    expect(tidyNotes("  First  point \r\n\n\n\nSecond\tpoint\n", 100)).toBe(
      "First point\n\nSecond point",
    );
  });
});
