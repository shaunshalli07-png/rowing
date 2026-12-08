import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  publishableClient,
  removeTestUser,
  type TestUser,
} from "./helpers";

// Rate limits, retention and the cleanup job (Phase 8).

const admin = adminClient();
let presenter: TestUser;
let other: TestUser;

const randomCode = () => String(100000 + Math.floor(Math.random() * 900000));
const monthsAgo = (months: number) => {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date.toISOString();
};
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

// A session of the given owner with one participant, one answer and one flag.
async function sessionWithData(owner: TestUser) {
  const deck = await owner.client
    .from("decks")
    .insert({ workspace_id: owner.workspaceId, title: "Retention" })
    .select("id")
    .single();
  if (deck.error) throw deck.error;
  const items = await owner.client.from("items").insert([
    { deck_id: deck.data.id, position: 0, type: "slide", content: {} },
    { deck_id: deck.data.id, position: 1, type: "free_text", content: { prompt: "Any?" } },
  ]);
  if (items.error) throw items.error;
  const created = await owner.client.rpc("create_session", {
    p_deck_id: deck.data.id,
    p_join_code: randomCode(),
  });
  if (created.error) throw created.error;
  const sessionId = created.data.id;
  const { data: sessionItems } = await admin
    .from("session_items")
    .select("id, position")
    .eq("session_id", sessionId)
    .order("position");
  const person = await admin
    .from("participants")
    .insert({ session_id: sessionId })
    .select("id")
    .single();
  if (person.error) throw person.error;
  await admin.from("responses").insert({
    session_id: sessionId,
    session_item_id: sessionItems![1]!.id,
    participant_id: person.data.id,
    payload: { text: "Hello" },
  });
  await admin
    .from("confusion_flags")
    .insert({ session_item_id: sessionItems![0]!.id, participant_id: person.data.id });
  return sessionId;
}

const counts = async (sessionId: string) => {
  const [participants, responses] = await Promise.all([
    admin
      .from("participants")
      .select("id", { count: "exact", head: true })
      .eq("session_id", sessionId),
    admin
      .from("responses")
      .select("id", { count: "exact", head: true })
      .eq("session_id", sessionId),
  ]);
  return [participants.count, responses.count];
};

const session = async (sessionId: string) =>
  (
    await admin
      .from("sessions")
      .select("status, ended_at, participant_data_deleted_at")
      .eq("id", sessionId)
      .single()
  ).data!;

const cleanup = async () => {
  const { data, error } = await admin.rpc("cleanup_expired_data");
  if (error) throw error;
  return data as Record<string, number>;
};

beforeAll(async () => {
  presenter = await createTestUser(admin, "hardening-a");
  other = await createTestUser(admin, "hardening-b");
});

afterAll(async () => {
  await removeTestUser(admin, presenter);
  await removeTestUser(admin, other);
});

describe("rate limits", () => {
  it("counts events for a key within a window", async () => {
    const key = `test:${crypto.randomUUID()}`;
    const count = async () =>
      (await admin.rpc("rate_limit_count", { p_key: key, p_window_seconds: 3600 })).data;
    expect(await count()).toBe(0);
    for (const expected of [1, 2, 3]) {
      const { data, error } = await admin.rpc("rate_limit_hit", {
        p_key: key,
        p_window_seconds: 3600,
      });
      expect(error).toBeNull();
      expect(data).toBe(expected);
    }
    expect(await count()).toBe(3);
    // Another key is counted separately.
    const elsewhere = await admin.rpc("rate_limit_hit", {
      p_key: `${key}:other`,
      p_window_seconds: 3600,
    });
    expect(elsewhere.data).toBe(1);
  });

  it("is closed to presenters and to the publishable key", async () => {
    await admin.rpc("rate_limit_hit", { p_key: "seeded", p_window_seconds: 3600 });
    for (const client of [presenter.client, publishableClient()]) {
      const hit = await client.rpc("rate_limit_hit", { p_key: "x", p_window_seconds: 60 });
      expect(hit.error).not.toBeNull();
      const count = await client.rpc("rate_limit_count", { p_key: "x", p_window_seconds: 60 });
      expect(count.error).not.toBeNull();
      const rows = await client.from("rate_limits").select("key");
      expect(rows.data ?? []).toEqual([]);
      const written = await client
        .from("rate_limits")
        .insert({ key: "forged", window_start: new Date().toISOString(), count: 1 });
      expect(written.error).not.toBeNull();
    }
  });
});

describe("retention setting", () => {
  it("defaults to 12 months and only the owner's workspace can be changed", async () => {
    const mine = await presenter.client
      .from("workspaces")
      .select("retention_months")
      .eq("id", presenter.workspaceId)
      .single();
    expect(mine.data!.retention_months).toBe(12);

    const changed = await presenter.client
      .from("workspaces")
      .update({ retention_months: 6 })
      .eq("id", presenter.workspaceId)
      .select("retention_months");
    expect(changed.data).toEqual([{ retention_months: 6 }]);

    const theirs = await other.client
      .from("workspaces")
      .update({ retention_months: 1 })
      .eq("id", presenter.workspaceId)
      .select("retention_months");
    expect(theirs.data ?? []).toEqual([]);

    const invalid = await presenter.client
      .from("workspaces")
      .update({ retention_months: 0 })
      .eq("id", presenter.workspaceId);
    expect(invalid.error).not.toBeNull();
    // Still not able to change the plan.
    const plan = await presenter.client
      .from("workspaces")
      .update({ plan: "enterprise" })
      .eq("id", presenter.workspaceId);
    expect(plan.error).not.toBeNull();
  });
});

describe("cleanup_expired_data", () => {
  it("deletes participant data only after the workspace's retention period", async () => {
    // The presenter keeps data for 6 months (set above), the other for 12.
    const old = await sessionWithData(presenter);
    const recent = await sessionWithData(presenter);
    const othersOld = await sessionWithData(other);
    const end = (id: string, months: number) =>
      admin
        .from("sessions")
        .update({ status: "ended", ended_at: monthsAgo(months) })
        .eq("id", id);
    await end(old, 7);
    await end(recent, 5);
    await end(othersOld, 7);

    const report = await cleanup();
    expect(report.sessions_cleared).toBeGreaterThanOrEqual(1);
    expect(report.participants_deleted).toBeGreaterThanOrEqual(1);

    expect(await counts(old)).toEqual([0, 0]);
    expect((await session(old)).participant_data_deleted_at).not.toBeNull();
    expect(await counts(recent)).toEqual([1, 1]);
    expect((await session(recent)).participant_data_deleted_at).toBeNull();
    // Seven months is inside the other workspace's 12.
    expect(await counts(othersOld)).toEqual([1, 1]);

    // The session itself and its items stay, so the report still opens.
    const { count: items } = await admin
      .from("session_items")
      .select("id", { count: "exact", head: true })
      .eq("session_id", old);
    expect(items).toBe(2);
  });

  it("ends sessions that were left running and frees their codes", async () => {
    const stale = await sessionWithData(presenter);
    const fresh = await sessionWithData(presenter);
    const forgotten = await sessionWithData(presenter);
    const waiting = await sessionWithData(presenter);
    await admin
      .from("sessions")
      .update({ status: "live", started_at: hoursAgo(30) })
      .eq("id", stale);
    await admin
      .from("sessions")
      .update({ status: "live", started_at: hoursAgo(2) })
      .eq("id", fresh);
    await admin
      .from("sessions")
      .update({ created_at: hoursAgo(8 * 24) })
      .eq("id", forgotten);
    await admin
      .from("sessions")
      .update({ created_at: hoursAgo(24) })
      .eq("id", waiting);

    const report = await cleanup();
    expect(report.sessions_ended).toBeGreaterThanOrEqual(2);
    expect((await session(stale)).status).toBe("ended");
    expect((await session(stale)).ended_at).not.toBeNull();
    expect((await session(forgotten)).status).toBe("ended");
    expect((await session(fresh)).status).toBe("live");
    expect((await session(waiting)).status).toBe("lobby");
    // Just ended, so the data is kept: retention counts from the end.
    expect(await counts(stale)).toEqual([1, 1]);
  });

  it("drops rate limit counters older than a day", async () => {
    const key = `old:${crypto.randomUUID()}`;
    await admin.from("rate_limits").insert([
      { key, window_start: hoursAgo(30), count: 5 },
      { key, window_start: hoursAgo(1), count: 2 },
    ]);
    await cleanup();
    const { data } = await admin.from("rate_limits").select("count").eq("key", key);
    expect(data).toEqual([{ count: 2 }]);
  });

  it("is closed to the publishable key", async () => {
    const anon = publishableClient();
    expect((await anon.rpc("cleanup_expired_data")).error).not.toBeNull();
    expect((await anon.rpc("orphaned_slide_files")).error).not.toBeNull();
    expect(
      (await anon.rpc("delete_session", { p_session_id: crypto.randomUUID() })).error,
    ).not.toBeNull();
    expect(
      (await anon.rpc("session_report", { p_session_id: crypto.randomUUID() })).error,
    ).not.toBeNull();
    expect(
      (await anon.rpc("session_progress", { p_session_id: crypto.randomUUID() })).error,
    ).not.toBeNull();
    expect(
      (await anon.rpc("session_export", { p_session_id: crypto.randomUUID() })).error,
    ).not.toBeNull();
  });

  it("is closed to presenters, as are the storage listings", async () => {
    expect((await presenter.client.rpc("cleanup_expired_data")).error).not.toBeNull();
    expect((await presenter.client.rpc("orphaned_slide_files")).error).not.toBeNull();
    expect(
      (
        await presenter.client.rpc("workspace_storage_files", {
          p_workspace_id: presenter.workspaceId,
        })
      ).error,
    ).not.toBeNull();
  });
});
