import { describe, expect, it } from "vitest";
import { insertAt, isPermutation, moveItem, removeAt, withDensePositions } from "./reorder";

describe("moveItem", () => {
  const list = ["a", "b", "c", "d"];

  it("moves an item down", () => {
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
  });

  it("moves an item up", () => {
    expect(moveItem(list, 3, 1)).toEqual(["a", "d", "b", "c"]);
  });

  it("moves to the ends", () => {
    expect(moveItem(list, 1, 0)).toEqual(["b", "a", "c", "d"]);
    expect(moveItem(list, 1, 3)).toEqual(["a", "c", "d", "b"]);
  });

  it("clamps a target outside the list", () => {
    expect(moveItem(list, 1, 99)).toEqual(["a", "c", "d", "b"]);
    expect(moveItem(list, 2, -5)).toEqual(["c", "a", "b", "d"]);
  });

  it("leaves the list alone for a bad source index or a no-op", () => {
    expect(moveItem(list, 9, 0)).toEqual(list);
    expect(moveItem(list, -1, 0)).toEqual(list);
    expect(moveItem(list, 2, 2)).toEqual(list);
  });

  it("does not mutate its input and keeps every item exactly once", () => {
    const copy = [...list];
    const moved = moveItem(list, 0, 3);
    expect(list).toEqual(copy);
    expect(isPermutation(list, moved)).toBe(true);
  });
});

describe("insertAt", () => {
  it("inserts at the start, middle and end", () => {
    expect(insertAt(["a", "b"], 0, "x")).toEqual(["x", "a", "b"]);
    expect(insertAt(["a", "b"], 1, "x")).toEqual(["a", "x", "b"]);
    expect(insertAt(["a", "b"], 2, "x")).toEqual(["a", "b", "x"]);
  });

  it("inserts several items in order and preserves the existing order", () => {
    expect(insertAt(["a", "b", "c"], 1, "x", "y", "z")).toEqual(["a", "x", "y", "z", "b", "c"]);
  });

  it("clamps the position", () => {
    expect(insertAt(["a"], 99, "x")).toEqual(["a", "x"]);
    expect(insertAt(["a"], -1, "x")).toEqual(["x", "a"]);
    expect(insertAt([], 5, "x")).toEqual(["x"]);
  });
});

describe("removeAt", () => {
  it("removes one item and closes the gap", () => {
    expect(removeAt(["a", "b", "c"], 1)).toEqual(["a", "c"]);
  });

  it("ignores an index outside the list", () => {
    expect(removeAt(["a"], 3)).toEqual(["a"]);
  });
});

describe("isPermutation", () => {
  it("accepts the same ids in any order", () => {
    expect(isPermutation(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
    expect(isPermutation([], [])).toBe(true);
  });

  it("rejects missing, extra, duplicated or unknown ids", () => {
    expect(isPermutation(["a", "b", "c"], ["a", "b"])).toBe(false);
    expect(isPermutation(["a", "b"], ["a", "b", "c"])).toBe(false);
    expect(isPermutation(["a", "b", "c"], ["a", "a", "b"])).toBe(false);
    expect(isPermutation(["a", "b", "c"], ["a", "b", "x"])).toBe(false);
  });
});

describe("withDensePositions", () => {
  it("rewrites positions as 0..n-1 in list order", () => {
    const items = [
      { id: "a", position: 4 },
      { id: "b", position: 0 },
      { id: "c", position: 2 },
    ];
    expect(withDensePositions(items).map((item) => item.position)).toEqual([0, 1, 2]);
  });
});
