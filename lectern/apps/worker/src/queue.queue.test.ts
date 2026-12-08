import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@lectern/shared";
import { parseWorkerEnv } from "./env";
import { fixture } from "./fixtures";
import { processJob, type Job } from "./job";
import { claimJob, createStore, createWorkerClient, type WorkerClient } from "./supabase-store";

// The queue against the local Supabase stack, with real conversions.
// Stop any running worker first: these tests claim jobs themselves.

const env = parseWorkerEnv(process.env);
const admin: WorkerClient = createWorkerClient(env);
const store = createStore(admin);
const quiet = { log: () => undefined };

let userId = "";
let workspaceId = "";
const page = (n: number) => ({
  image_path: `x/${n}.webp`,
  thumb_path: `x/${n}.thumb.webp`,
  width: 1920,
  height: 1080,
  extracted_text: `Page ${n}`,
  speaker_notes: n === 1 ? "First note" : null,
});

async function must<T>(query: PromiseLike<{ data: T; error: { message: string } | null }>) {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as NonNullable<T>;
}

async function newDeck(labels: string[] = []) {
  const deck = await must(
    admin
      .from("decks")
      .insert({ workspace_id: workspaceId, title: "Queue test" })
      .select()
      .single(),
  );
  if (labels.length > 0) {
    await must(
      admin
        .from("items")
        .insert(
          labels.map((label, position) => ({
            deck_id: deck.id,
            position,
            type: "mcq",
            content: { prompt: label, options: [] },
          })),
        )
        .select("id"),
    );
  }
  return deck.id;
}

async function newJob(deckId: string, file: string | null, insertAt: number | null = null) {
  const path = `${workspaceId}/${deckId}/${randomUUID()}/${file ?? "none.pdf"}`;
  if (file) {
    const upload = await admin.storage.from("originals").upload(path, fixture(file));
    if (upload.error) throw new Error(upload.error.message);
  }
  return must(
    admin
      .from("conversion_jobs")
      .insert({
        deck_id: deckId,
        workspace_id: workspaceId,
        created_by: userId,
        original_path: path,
        original_name: file ?? "none.pdf",
        insert_at_position: insertAt,
      })
      .select()
      .single(),
  );
}

const jobRow = (id: string) => must(admin.from("conversion_jobs").select().eq("id", id).single());

const deckOrder = async (deckId: string) => {
  const items = await must(
    admin
      .from("items")
      .select("position, type, content, extracted_text, speaker_notes, image_path, source_job_id")
      .eq("deck_id", deckId)
      .order("position"),
  );
  expect(items.map((item) => item.position)).toEqual(items.map((_, index) => index));
  return items;
};

const labelsOf = (items: Awaited<ReturnType<typeof deckOrder>>) =>
  items.map((item) =>
    item.type === "slide"
      ? (item.extracted_text ?? "slide")
      : (item.content as { prompt: string }).prompt,
  );

const claim = async (staleAfter?: string): Promise<Job | null> => {
  const rows = await must(
    admin.rpc("claim_conversion_job", staleAfter ? { p_stale_after: staleAfter } : {}),
  );
  return rows[0] ?? null;
};

// Makes a claimed job look abandoned.
const abandon = (id: string) =>
  must(
    admin
      .from("conversion_jobs")
      .update({ locked_at: new Date(Date.now() - 11 * 60_000).toISOString() })
      .eq("id", id)
      .select("id"),
  );

beforeAll(async () => {
  const email = `queue-${randomUUID()}@example.test`;
  const created = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (created.error) throw created.error;
  userId = created.data.user.id;
  const member = await must(
    admin.from("workspace_members").select("workspace_id").eq("user_id", userId).single(),
  );
  workspaceId = member.workspace_id;
});

afterAll(async () => {
  await admin.from("workspaces").delete().eq("id", workspaceId);
  await admin.auth.admin.deleteUser(userId);
});

// Each test starts from an empty queue, so it claims only its own jobs.
beforeEach(async () => {
  await admin
    .from("conversion_jobs")
    .update({ status: "failed", error: "Cleared by the worker test suite.", locked_at: null })
    .in("status", ["queued", "processing"]);
});

describe("claim_conversion_job", () => {
  it("hands a job to exactly one of several workers asking at once", async () => {
    const job = await newJob(await newDeck(), null);
    const claims = await Promise.all(Array.from({ length: 6 }, () => claim()));
    const winners = claims.filter((claimed) => claimed !== null);
    expect(winners).toHaveLength(1);
    expect(winners[0]).toMatchObject({ id: job.id, status: "processing", attempts: 1 });
    expect(winners[0]?.locked_at).not.toBeNull();
  });

  it("takes the oldest job first and leaves a job in progress alone", async () => {
    const deckId = await newDeck();
    const first = await newJob(deckId, null);
    const second = await newJob(deckId, null);
    expect((await claim())?.id).toBe(first.id);
    expect((await claim())?.id).toBe(second.id);
    expect(await claim()).toBeNull();
  });

  it("claims an abandoned job again, and gives up after three attempts", async () => {
    const job = await newJob(await newDeck(), null);
    for (const attempt of [1, 2, 3]) {
      const claimed = await claim();
      expect(claimed).toMatchObject({ id: job.id, attempts: attempt });
      // Still locked: nobody else may take it.
      expect(await claim()).toBeNull();
      await abandon(job.id);
    }

    // The fourth look finds it abandoned with no attempts left.
    expect(await claim()).toBeNull();
    const failed = await jobRow(job.id);
    expect(failed).toMatchObject({ status: "failed", attempts: 3, locked_at: null });
    expect(failed.error).toMatch(/could not convert this file/i);
    expect(failed.finished_at).not.toBeNull();

    // And it stays failed.
    expect(await claim()).toBeNull();
    expect(await claim("0 seconds")).toBeNull();
    expect((await jobRow(job.id)).status).toBe("failed");
  });
});

describe("fail_conversion_job", () => {
  const fail = (job: Job, retry: boolean, attempt = job.attempts) =>
    must(
      admin.rpc("fail_conversion_job", {
        p_job_id: job.id,
        p_attempt: attempt,
        p_error: "Safe message.",
        p_retry: retry,
      }),
    );

  it("requeues a fault twice, then fails the job for good on the third", async () => {
    const job = await newJob(await newDeck(), null);
    expect(await fail((await claim())!, true)).toBe("queued");
    expect((await jobRow(job.id)).error).toBeNull();
    expect(await fail((await claim())!, true)).toBe("queued");
    expect(await fail((await claim())!, true)).toBe("failed");

    expect(await jobRow(job.id)).toMatchObject({
      status: "failed",
      attempts: 3,
      error: "Safe message.",
    });
    expect(await claim()).toBeNull();
    expect(await claim("0 seconds")).toBeNull();
  });

  it("fails at once when the file is the problem", async () => {
    const job = await newJob(await newDeck(), null);
    expect(await fail((await claim())!, false)).toBe("failed");
    expect(await jobRow(job.id)).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("ignores a worker that no longer holds the job", async () => {
    const job = await newJob(await newDeck(), null);
    const stale = (await claim())!;
    await abandon(job.id);
    const current = (await claim())!;
    expect(current.attempts).toBe(2);

    // The first worker wakes up and reports failure: nothing changes.
    expect(await fail(stale, false)).toBe("processing");
    expect((await jobRow(job.id)).status).toBe("processing");
    expect(await must(admin.rpc("touch_conversion_job", { p_job_id: job.id, p_attempt: 1 }))).toBe(
      false,
    );
    expect(await must(admin.rpc("touch_conversion_job", { p_job_id: job.id, p_attempt: 2 }))).toBe(
      true,
    );
  });
});

describe("complete_conversion_job", () => {
  const complete = (job: Job, pages: unknown[], attempt = job.attempts) =>
    admin.rpc("complete_conversion_job", {
      p_job_id: job.id,
      p_attempt: attempt,
      p_pages: pages as never,
    });

  it("inserts slides into the middle of a deck and keeps the other items in order", async () => {
    const deckId = await newDeck(["A", "B", "C", "D"]);
    const job = await newJob(deckId, null, 2);
    const claimed = (await claim())!;

    expect(await must(complete(claimed, [page(1), page(2), page(3)]))).toBe(3);
    const items = await deckOrder(deckId);
    expect(labelsOf(items)).toEqual(["A", "B", "Page 1", "Page 2", "Page 3", "C", "D"]);
    expect(items[2]).toMatchObject({
      type: "slide",
      image_path: "x/1.webp",
      speaker_notes: "First note",
      source_job_id: job.id,
    });
    expect(items[3]?.speaker_notes).toBeNull();
    expect(await jobRow(job.id)).toMatchObject({ status: "done", page_count: 3, error: null });

    // Reported twice (a retry after a lost reply): nothing is added again.
    expect(await must(complete(claimed, [page(1), page(2), page(3)]))).toBe(3);
    expect(await deckOrder(deckId)).toHaveLength(7);
  });

  it("adds to the end when no position was given or the deck has shrunk", async () => {
    const atEnd = await newDeck(["A", "B"]);
    await newJob(atEnd, null, null);
    await must(complete((await claim())!, [page(1)]));
    expect(labelsOf(await deckOrder(atEnd))).toEqual(["A", "B", "Page 1"]);

    const shrunk = await newDeck(["A"]);
    await newJob(shrunk, null, 9);
    await must(complete((await claim())!, [page(1), page(2)]));
    expect(labelsOf(await deckOrder(shrunk))).toEqual(["A", "Page 1", "Page 2"]);

    const atStart = await newDeck(["A", "B"]);
    await newJob(atStart, null, 0);
    await must(complete((await claim())!, [page(1)]));
    expect(labelsOf(await deckOrder(atStart))).toEqual(["Page 1", "A", "B"]);
  });

  it("refuses a worker that does not hold the job, and a deck with no room", async () => {
    const deckId = await newDeck(["A"]);
    const job = await newJob(deckId, null, 0);

    // Not claimed yet.
    expect((await complete({ ...job, attempts: 0 }, [page(1)])).error?.message).toContain(
      "job_not_claimed",
    );
    const claimed = (await claim())!;
    expect((await complete(claimed, [page(1)], 7)).error?.message).toContain("job_not_claimed");
    expect((await complete(claimed, [])).error?.message).toContain("no_pages");

    const tooMany = Array.from({ length: 300 }, (_, index) => page(index + 1));
    expect((await complete(claimed, tooMany)).error?.message).toContain("deck_full");
    // Nothing was half done.
    expect(labelsOf(await deckOrder(deckId))).toEqual(["A"]);
    expect((await jobRow(job.id)).status).toBe("processing");
  });
});

describe("who may use the queue", () => {
  it("is closed to participants and to signed in presenters", async () => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!key)
      throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is not set. Run pnpm env:local.");
    const options = { auth: { persistSession: false, autoRefreshToken: false } };

    const email = `queue-presenter-${randomUUID()}@example.test`;
    const password = randomUUID();
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
    if (created.error) throw created.error;
    const presenter = createClient<Database>(url, key, options);
    const signedIn = await presenter.auth.signInWithPassword({ email, password });
    if (signedIn.error) throw signedIn.error;

    const job = await newJob(await newDeck(), null);
    try {
      for (const client of [createClient<Database>(url, key, options), presenter]) {
        const calls = [
          client.rpc("claim_conversion_job"),
          client.rpc("touch_conversion_job", { p_job_id: job.id, p_attempt: 0 }),
          client.rpc("complete_conversion_job", {
            p_job_id: job.id,
            p_attempt: 0,
            p_pages: [page(1)],
          }),
          client.rpc("fail_conversion_job", { p_job_id: job.id, p_attempt: 0, p_error: "x" }),
        ];
        for (const call of calls) {
          const { data, error } = await call;
          expect(data).toBeNull();
          expect(error?.code).toBe("42501");
        }
      }
      expect((await jobRow(job.id)).status).toBe("queued");
    } finally {
      const member = await admin
        .from("workspace_members")
        .select("workspace_id")
        .eq("user_id", created.data.user.id)
        .single();
      if (member.data) await admin.from("workspaces").delete().eq("id", member.data.workspace_id);
      await admin.auth.admin.deleteUser(created.data.user.id);
    }
  });
});

describe("a whole job against storage and the database", () => {
  it("converts a PowerPoint file with a hidden slide into the middle of a deck", async () => {
    const deckId = await newDeck(["A", "B", "C"]);
    const job = await newJob(deckId, "hidden-slide.pptx", 1);
    const claimed = (await claimJob(admin))!;
    expect(claimed.id).toBe(job.id);
    expect(await processJob(claimed, store, quiet)).toBe("done");

    const items = await deckOrder(deckId);
    expect(labelsOf(items)).toEqual([
      "A",
      "Visible one Alpha content",
      "Visible three Charlie content",
      "Visible four Delta content",
      "B",
      "C",
    ]);
    expect(items.slice(1, 4).map((item) => item.speaker_notes)).toEqual([
      "Notes for alpha.",
      "Notes for charlie.",
      "Notes for delta.",
    ]);
    expect(await jobRow(job.id)).toMatchObject({ status: "done", page_count: 3, attempts: 1 });

    // The images are in the private bucket, under this job's folder.
    const base = `${workspaceId}/${deckId}/${job.id}`;
    expect(items[1]?.image_path).toBe(`${base}/1.webp`);
    const listed = await must(admin.storage.from("slides").list(base));
    expect(listed.map((file) => file.name).sort()).toEqual(
      [1, 2, 3].flatMap((n) => [`${n}.thumb.webp`, `${n}.webp`]).sort(),
    );
    const image = await admin.storage.from("slides").download(`${base}/1.webp`);
    expect(image.data?.size).toBeGreaterThan(1000);
  });

  it("fails a corrupt file and a mislabelled file with a safe message, adding nothing", async () => {
    const deckId = await newDeck(["A"]);
    for (const file of ["corrupt.pptx", "wrong-extension.pdf"]) {
      const job = await newJob(deckId, file, 0);
      expect(await processJob((await claimJob(admin))!, store, quiet), file).toBe("failed");
      const row = await jobRow(job.id);
      expect(row.status, file).toBe("failed");
      expect(row.attempts, file).toBe(1);
      expect(row.error, file).toMatch(/^(We could not open this file|This file is not a real PDF)/);
      // Nothing about our machines in what the presenter is shown.
      expect(row.error, file).not.toMatch(/\/tmp|soffice|pdfinfo|Error:|at /);
      const left = await must(
        admin.storage.from("slides").list(`${workspaceId}/${deckId}/${job.id}`),
      );
      expect(left, file).toEqual([]);
    }
    expect(labelsOf(await deckOrder(deckId))).toEqual(["A"]);
  });

  it("retries when the original cannot be fetched, then fails for good", async () => {
    // The job row exists but nothing was uploaded.
    const job = await newJob(await newDeck(), null);
    expect(await processJob((await claimJob(admin))!, store, quiet)).toBe("queued");
    expect(await processJob((await claimJob(admin))!, store, quiet)).toBe("queued");
    expect(await processJob((await claimJob(admin))!, store, quiet)).toBe("failed");
    const row = await jobRow(job.id);
    expect(row).toMatchObject({ status: "failed", attempts: 3 });
    expect(row.error).toBe(
      "Something went wrong while converting this file. Try uploading it again.",
    );
    expect(await claimJob(admin)).toBeNull();
  });
});

describe("a worker that dies mid-run", () => {
  const children: ChildProcess[] = [];
  afterAll(() => children.forEach((child) => child.kill("SIGKILL")));

  const startWorker = (port: number) => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      env: { ...process.env, WORKER_POLL_INTERVAL_MS: "200", PORT: String(port) },
      stdio: "ignore",
    });
    children.push(child);
    return child;
  };

  const until = async (check: () => Promise<boolean>, what: string, timeoutMs = 90_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (await check()) return;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`Timed out waiting for ${what}`);
  };

  it("has its job picked up again and finished by the next worker", async () => {
    const deckId = await newDeck(["A", "B"]);
    const job = await newJob(deckId, "fifty-slides.pptx", 1);

    // The first worker claims the job and is killed part way through.
    const first = startWorker(18_081);
    await until(async () => (await jobRow(job.id)).status === "processing", "the first claim");
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    first.kill("SIGKILL");
    await new Promise((resolve) => first.once("exit", resolve));

    const left = await jobRow(job.id);
    expect(left).toMatchObject({ status: "processing", attempts: 1 });
    expect(await deckOrder(deckId)).toHaveLength(2);

    // A second worker leaves it alone while the lock is fresh.
    const second = startWorker(18_082);
    await new Promise((resolve) => setTimeout(resolve, 2_000));
    expect(await jobRow(job.id)).toMatchObject({ status: "processing", attempts: 1 });

    // Ten minutes pass (the lock is aged by hand). The job is claimed again.
    await abandon(job.id);
    await until(
      async () => (await jobRow(job.id)).status === "done",
      "the second worker to finish",
    );
    second.kill("SIGTERM");

    expect(await jobRow(job.id)).toMatchObject({ status: "done", attempts: 2, page_count: 50 });
    const items = await deckOrder(deckId);
    expect(items).toHaveLength(52);
    const labels = labelsOf(items);
    expect(labels[0]).toBe("A");
    expect(labels[1]).toBe("Slide 1 Body text for slide 1");
    expect(labels[50]).toBe("Slide 50 Body text for slide 50");
    expect(labels[51]).toBe("B");
    // Every slide exactly once, whatever the first worker had got to.
    expect(new Set(items.map((item) => item.image_path).filter(Boolean)).size).toBe(50);
  });
});
