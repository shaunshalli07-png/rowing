import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database, Json } from "@lectern/shared";
import type { WorkerEnv } from "./env";
import type { Job, JobStore, PageRecord } from "./job";

export type WorkerClient = SupabaseClient<Database>;

export function createWorkerClient(env: WorkerEnv): WorkerClient {
  return createClient<Database>(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Claims the next job, if there is one.
export async function claimJob(client: WorkerClient): Promise<Job | null> {
  const { data, error } = await client.rpc("claim_conversion_job");
  if (error) throw new Error(`claim_conversion_job failed: ${error.message}`);
  return data?.[0] ?? null;
}

const CHUNK = 100;

export function createStore(client: WorkerClient): JobStore {
  const slides = client.storage.from("slides");
  return {
    async download(path) {
      const { data, error } = await client.storage.from("originals").download(path);
      if (error || !data) throw new Error(`Download failed: ${error?.message ?? "no data"}`);
      return Buffer.from(await data.arrayBuffer());
    },

    async uploadSlide(path, data) {
      // Upsert: a retried job writes the same paths again.
      const { error } = await slides.upload(path, data, {
        contentType: "image/webp",
        cacheControl: "31536000",
        upsert: true,
      });
      if (error) throw new Error(`Upload of ${path} failed: ${error.message}`);
    },

    async removeSlides(paths) {
      for (let start = 0; start < paths.length; start += CHUNK) {
        await slides.remove(paths.slice(start, start + CHUNK));
      }
    },

    async itemCount(deckId) {
      const { count, error } = await client
        .from("items")
        .select("id", { count: "exact", head: true })
        .eq("deck_id", deckId);
      if (error) throw new Error(`Counting items failed: ${error.message}`);
      return count ?? 0;
    },

    async touch(job) {
      const { data, error } = await client.rpc("touch_conversion_job", {
        p_job_id: job.id,
        p_attempt: job.attempts,
      });
      if (error) throw new Error(`touch_conversion_job failed: ${error.message}`);
      return data === true;
    },

    async complete(job, pages: PageRecord[]) {
      const { error } = await client.rpc("complete_conversion_job", {
        p_job_id: job.id,
        p_attempt: job.attempts,
        p_pages: pages as unknown as Json,
      });
      if (error) throw new Error(`complete_conversion_job failed: ${error.message}`);
    },

    async fail(job, message, retry) {
      const { data, error } = await client.rpc("fail_conversion_job", {
        p_job_id: job.id,
        p_attempt: job.attempts,
        p_error: message,
        p_retry: retry,
      });
      if (error) throw new Error(`fail_conversion_job failed: ${error.message}`);
      return data ?? "failed";
    },
  };
}
