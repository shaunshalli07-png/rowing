import { describe, expect, it } from "vitest";
import { DEFAULT_POLL_INTERVAL_MS, pollIntervalMs } from "./config";

describe("pollIntervalMs", () => {
  it("falls back to the default", () => {
    expect(pollIntervalMs({})).toBe(DEFAULT_POLL_INTERVAL_MS);
    expect(pollIntervalMs({ WORKER_POLL_INTERVAL_MS: "soon" })).toBe(DEFAULT_POLL_INTERVAL_MS);
    expect(pollIntervalMs({ WORKER_POLL_INTERVAL_MS: "-5" })).toBe(DEFAULT_POLL_INTERVAL_MS);
  });

  it("reads a valid value", () => {
    expect(pollIntervalMs({ WORKER_POLL_INTERVAL_MS: "500" })).toBe(500);
  });
});
