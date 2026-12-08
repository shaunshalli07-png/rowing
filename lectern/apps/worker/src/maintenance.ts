import type { WorkerClient } from "./supabase-store";

const DAY_MS = 24 * 60 * 60 * 1000;
// Originals are kept for a week after conversion, in case a job needs to be
// run again (docs/RUNBOOK.md), then removed.
const KEEP_ORIGINALS_MS = 7 * DAY_MS;
const CHUNK = 100;

export type MaintenanceReport = {
  database: Record<string, number>;
  originals_removed: number;
  orphaned_slides_removed: number;
};

// The daily cleanup (build plan Phase 8): ends abandoned sessions and deletes
// participant data past its retention period (one database function), then
// removes stored files nothing needs any more.
export async function runMaintenance(
  client: WorkerClient,
  now: Date = new Date(),
): Promise<MaintenanceReport> {
  const cleaned = await client.rpc("cleanup_expired_data");
  if (cleaned.error) throw new Error(`cleanup_expired_data failed: ${cleaned.error.message}`);

  // Uploaded originals of jobs that finished, either way, over a week ago.
  const cutoff = new Date(now.getTime() - KEEP_ORIGINALS_MS).toISOString();
  const jobs = await client
    .from("conversion_jobs")
    .select("id, original_path")
    .in("status", ["done", "failed"])
    .is("original_removed_at", null)
    .lt("finished_at", cutoff)
    .limit(500);
  if (jobs.error) throw new Error(`Listing old originals failed: ${jobs.error.message}`);
  let originalsRemoved = 0;
  for (let at = 0; at < jobs.data.length; at += CHUNK) {
    const batch = jobs.data.slice(at, at + CHUNK);
    const removed = await client.storage
      .from("originals")
      .remove(batch.map((job) => job.original_path));
    if (removed.error) throw new Error(`Removing originals failed: ${removed.error.message}`);
    const marked = await client
      .from("conversion_jobs")
      .update({ original_removed_at: now.toISOString() })
      .in(
        "id",
        batch.map((job) => job.id),
      );
    if (marked.error) throw new Error(`Marking originals failed: ${marked.error.message}`);
    originalsRemoved += batch.length;
  }

  // Slide images that no deck and no past session points to.
  const orphans = await client.rpc("orphaned_slide_files", { p_limit: 500 });
  if (orphans.error) throw new Error(`orphaned_slide_files failed: ${orphans.error.message}`);
  for (let at = 0; at < orphans.data.length; at += CHUNK) {
    const removed = await client.storage.from("slides").remove(orphans.data.slice(at, at + CHUNK));
    if (removed.error) throw new Error(`Removing slide files failed: ${removed.error.message}`);
  }

  return {
    database: cleaned.data as Record<string, number>,
    originals_removed: originalsRemoved,
    orphaned_slides_removed: orphans.data.length,
  };
}

// Runs the cleanup shortly after start and then once a day. A failure is
// logged and tried again the next day: it never stops the worker.
export function scheduleMaintenance(
  client: WorkerClient,
  log: (message: string) => void = console.log,
): { stop: () => void } {
  const run = () => {
    runMaintenance(client)
      .then((report) => log(`Maintenance done: ${JSON.stringify(report)}`))
      .catch((error: unknown) =>
        log(`Maintenance failed: ${error instanceof Error ? error.message : String(error)}`),
      );
  };
  const first = setTimeout(run, 60_000);
  const daily = setInterval(run, DAY_MS);
  first.unref();
  daily.unref();
  return {
    stop: () => {
      clearTimeout(first);
      clearInterval(daily);
    },
  };
}
