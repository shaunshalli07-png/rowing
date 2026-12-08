import { describe, expect, it, vi } from "vitest";
import type { Job } from "./job";
import { startLoop } from "./loop";

const job = (id: string) => ({ id, attempts: 1 }) as Job;

describe("startLoop", () => {
  it("runs one job at a time and drains the queue without waiting", async () => {
    const queue = [job("a"), job("b"), job("c")];
    let active = 0;
    let mostAtOnce = 0;
    const done: string[] = [];

    const loop = startLoop({
      claim: async () => queue.shift() ?? null,
      process: async (claimed) => {
        active += 1;
        mostAtOnce = Math.max(mostAtOnce, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active -= 1;
        done.push(claimed.id);
        return "done";
      },
      // Long enough that only back to back claims can finish in time.
      intervalMs: 60_000,
      log: () => undefined,
    });

    await vi.waitFor(() => expect(done).toEqual(["a", "b", "c"]), { timeout: 2_000 });
    expect(mostAtOnce).toBe(1);
    await loop.stop();
  });

  it("keeps polling after a failed poll", async () => {
    let polls = 0;
    const loop = startLoop({
      claim: async () => {
        polls += 1;
        if (polls === 1) throw new Error("database is away");
        return null;
      },
      process: async () => "done",
      intervalMs: 5,
      log: () => undefined,
    });
    await vi.waitFor(() => expect(polls).toBeGreaterThan(2), { timeout: 2_000 });
    await loop.stop();
    const after = polls;
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(polls).toBe(after);
  });
});
