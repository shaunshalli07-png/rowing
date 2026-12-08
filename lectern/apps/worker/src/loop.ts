import type { Job, JobOutcome } from "./job";

type LoopOptions = {
  claim: () => Promise<Job | null>;
  process: (job: Job) => Promise<JobOutcome>;
  intervalMs: number;
  log?: (message: string) => void;
};

export type Loop = { stop: () => Promise<void>; lastPollAt: () => number };

// Polls for work and runs one job at a time (build plan section 19, item 7).
// After a job it looks again at once, so a queue drains without idle gaps.
export function startLoop(options: LoopOptions): Loop {
  const log = options.log ?? console.log;
  let stopped = false;
  let lastPoll = Date.now();
  let timer: NodeJS.Timeout | null = null;
  let wake: (() => void) | null = null;

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      wake = resolve;
      timer = setTimeout(resolve, ms);
    });

  const running = (async () => {
    while (!stopped) {
      let worked = false;
      try {
        lastPoll = Date.now();
        const job = await options.claim();
        if (job) {
          worked = true;
          log(`Claimed job ${job.id} (attempt ${job.attempts}).`);
          await options.process(job);
        }
      } catch (error) {
        // The database being away for a moment must not stop the worker.
        log(`Poll failed: ${error instanceof Error ? error.message : String(error)}`);
      }
      if (!worked && !stopped) await sleep(options.intervalMs);
    }
  })();

  return {
    lastPollAt: () => lastPoll,
    stop: async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      wake?.();
      await running;
    },
  };
}
