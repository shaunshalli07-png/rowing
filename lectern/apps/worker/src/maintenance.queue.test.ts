import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseWorkerEnv } from "./env";
import { runMaintenance } from "./maintenance";
import { createWorkerClient, type WorkerClient } from "./supabase-store";

// The daily cleanup against the local Supabase stack.

const admin: WorkerClient = createWorkerClient(parseWorkerEnv(process.env));
let userId = "";
let workspaceId = "";
let deckId = "";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

async function job(status: "done" | "failed" | "queued", finishedDaysAgo: number | null) {
  const path = `${workspaceId}/${deckId}/uploads/${randomUUID()}.pdf`;
  const uploaded = await admin.storage
    .from("originals")
    .upload(path, Buffer.from("%PDF-1.4 test"), { contentType: "application/pdf" });
  if (uploaded.error) throw new Error(uploaded.error.message);
  const { data, error } = await admin
    .from("conversion_jobs")
    .insert({
      deck_id: deckId,
      workspace_id: workspaceId,
      original_path: path,
      original_name: "talk.pdf",
      status,
      finished_at: finishedDaysAgo === null ? null : daysAgo(finishedDaysAgo),
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { id: data.id, path };
}

const exists = async (bucket: string, path: string) => {
  const { data } = await admin.storage.from(bucket).download(path);
  return data !== null;
};

beforeAll(async () => {
  const created = await admin.auth.admin.createUser({
    email: `maintenance-${randomUUID()}@example.test`,
    email_confirm: true,
  });
  if (created.error) throw new Error(created.error.message);
  userId = created.data.user.id;
  const member = await admin
    .from("workspace_members")
    .select("workspace_id")
    .eq("user_id", userId)
    .single();
  workspaceId = member.data!.workspace_id;
  const deck = await admin
    .from("decks")
    .insert({ workspace_id: workspaceId, title: "Maintenance" })
    .select("id")
    .single();
  deckId = deck.data!.id;
});

afterAll(async () => {
  await admin.from("workspaces").delete().eq("id", workspaceId);
  await admin.auth.admin.deleteUser(userId);
});

describe("runMaintenance", () => {
  it("removes originals a week after their job finished, and only those", async () => {
    const oldDone = await job("done", 8);
    const oldFailed = await job("failed", 10);
    const recent = await job("done", 2);
    const waiting = await job("queued", null);

    const report = await runMaintenance(admin);
    expect(report.originals_removed).toBeGreaterThanOrEqual(2);
    expect(report.database).toHaveProperty("sessions_cleared");

    expect(await exists("originals", oldDone.path)).toBe(false);
    expect(await exists("originals", oldFailed.path)).toBe(false);
    expect(await exists("originals", recent.path)).toBe(true);
    expect(await exists("originals", waiting.path)).toBe(true);

    const { data: rows } = await admin
      .from("conversion_jobs")
      .select("id, original_removed_at")
      .in("id", [oldDone.id, oldFailed.id, recent.id, waiting.id]);
    const removed = new Map(rows!.map((row) => [row.id, row.original_removed_at !== null]));
    expect(removed.get(oldDone.id)).toBe(true);
    expect(removed.get(oldFailed.id)).toBe(true);
    expect(removed.get(recent.id)).toBe(false);
    expect(removed.get(waiting.id)).toBe(false);

    // Running it again finds nothing more to do for these jobs.
    await runMaintenance(admin);
    expect(await exists("originals", recent.path)).toBe(true);
  });

  it("never removes a slide file less than a day old, referenced or not", async () => {
    const path = `${workspaceId}/${deckId}/${randomUUID()}.webp`;
    const uploaded = await admin.storage
      .from("slides")
      .upload(path, Buffer.from("not really an image"), { contentType: "image/webp" });
    if (uploaded.error) throw new Error(uploaded.error.message);
    await runMaintenance(admin);
    expect(await exists("slides", path)).toBe(true);
    await admin.storage.from("slides").remove([path]);
  });
});
