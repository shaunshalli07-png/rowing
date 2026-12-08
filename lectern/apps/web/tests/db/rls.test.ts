import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  publishableClient,
  removeTestUser,
  seedWorkspace,
  type SeededRows,
  type TestUser,
} from "./helpers";

const ALL_TABLES = [
  "workspaces",
  "workspace_members",
  "profiles",
  "decks",
  "items",
  "conversion_jobs",
  "sessions",
  "session_items",
  "participants",
  "responses",
  "confusion_flags",
  "usage_events",
] as const;

const admin = adminClient();
let userA: TestUser;
let userB: TestUser;
let rowsA: SeededRows;
let rowsB: SeededRows;

beforeAll(async () => {
  userA = await createTestUser(admin, "rls-a");
  userB = await createTestUser(admin, "rls-b");
  rowsA = await seedWorkspace(admin, userA);
  rowsB = await seedWorkspace(admin, userB);
});

afterAll(async () => {
  await removeTestUser(admin, userA);
  await removeTestUser(admin, userB);
});

describe("new presenter", () => {
  it("gets a profile and a personal workspace they own", async () => {
    const profile = await admin.from("profiles").select("id").eq("id", userA.id);
    expect(profile.data).toHaveLength(1);

    const membership = await admin
      .from("workspace_members")
      .select("role, workspaces(name, plan)")
      .eq("user_id", userA.id);
    expect(membership.data).toEqual([
      { role: "owner", workspaces: { name: "Personal workspace", plan: "free" } },
    ]);
  });
});

describe("the publishable key without a session", () => {
  it("reads zero rows from every table, although every table has rows", async () => {
    const anon = publishableClient();
    for (const table of ALL_TABLES) {
      const withSecret = await admin.from(table).select("*", { count: "exact", head: true });
      expect(withSecret.count, `${table} should hold seeded rows`).toBeGreaterThan(0);

      const result = await anon.from(table).select("*");
      expect(result.data ?? [], `anon read rows from ${table}`).toEqual([]);
    }
  });

  it("cannot write to any table", async () => {
    const anon = publishableClient();
    const deck = await anon
      .from("decks")
      .insert({ workspace_id: userB.workspaceId, title: "Anon deck" })
      .select();
    expect(deck.error).not.toBeNull();

    const response = await anon
      .from("responses")
      .insert({
        session_id: rowsB.sessionId,
        session_item_id: rowsB.sessionItemId,
        participant_id: rowsB.participantId,
        payload: { option_ids: ["b"] },
      })
      .select();
    expect(response.error).not.toBeNull();

    await anon.from("decks").delete().eq("id", rowsB.deckId);
    await anon.from("responses").update({ is_correct: false }).eq("id", rowsB.responseId);
    const deckAfter = await admin.from("decks").select("id").eq("id", rowsB.deckId);
    expect(deckAfter.data).toHaveLength(1);
    const responseAfter = await admin
      .from("responses")
      .select("is_correct")
      .eq("id", rowsB.responseId)
      .single();
    expect(responseAfter.data?.is_correct).toBe(true);
  });

  it("cannot call the membership helpers", async () => {
    const anon = publishableClient();
    const workspace = { workspace_id: userB.workspaceId };
    const calls = [
      await anon.rpc("is_workspace_member", workspace),
      await anon.rpc("is_workspace_owner", workspace),
      await anon.rpc("can_access_deck", { deck_id: rowsB.deckId }),
      await anon.rpc("can_access_session", { session_id: rowsB.sessionId }),
      await anon.rpc("can_access_session_item", { session_item_id: rowsB.sessionItemId }),
    ];
    for (const result of calls) {
      expect(result.error).not.toBeNull();
      expect(result.data).toBeNull();
    }
  });
});

describe("presenter A against presenter B's workspace", () => {
  it("sees only their own rows in every table", async () => {
    const expected: Record<(typeof ALL_TABLES)[number], number> = {
      workspaces: 1,
      workspace_members: 1,
      profiles: 1,
      decks: 1,
      items: 1,
      conversion_jobs: 1,
      sessions: 1,
      session_items: 1,
      participants: 1,
      responses: 1,
      confusion_flags: 1,
      usage_events: 1,
    };
    for (const table of ALL_TABLES) {
      const result = await userA.client.from(table).select("*");
      expect(result.error, `${table} select`).toBeNull();
      expect(result.data, `${table} row count`).toHaveLength(expected[table]);
    }
  });

  it("cannot read B's decks, items, sessions or responses by id", async () => {
    const a = userA.client;
    expect((await a.from("decks").select("id").eq("id", rowsB.deckId)).data).toEqual([]);
    expect((await a.from("items").select("id").eq("id", rowsB.itemId)).data).toEqual([]);
    expect((await a.from("conversion_jobs").select("id").eq("id", rowsB.jobId)).data).toEqual([]);
    expect((await a.from("sessions").select("id").eq("id", rowsB.sessionId)).data).toEqual([]);
    expect((await a.from("session_items").select("id").eq("id", rowsB.sessionItemId)).data).toEqual(
      [],
    );
    expect((await a.from("participants").select("id").eq("id", rowsB.participantId)).data).toEqual(
      [],
    );
    expect((await a.from("responses").select("id").eq("id", rowsB.responseId)).data).toEqual([]);
    expect(
      (
        await a
          .from("confusion_flags")
          .select("participant_id")
          .eq("session_item_id", rowsB.sessionItemId)
      ).data,
    ).toEqual([]);
    expect((await a.from("usage_events").select("id").eq("id", rowsB.usageEventId)).data).toEqual(
      [],
    );
    expect((await a.from("workspaces").select("id").eq("id", userB.workspaceId)).data).toEqual([]);
    expect((await a.from("profiles").select("id").eq("id", userB.id)).data).toEqual([]);
  });

  it("cannot insert into B's workspace", async () => {
    const a = userA.client;
    const deck = await a.from("decks").insert({ workspace_id: userB.workspaceId, title: "Mine" });
    expect(deck.error).not.toBeNull();

    const item = await a
      .from("items")
      .insert({ deck_id: rowsB.deckId, position: 1, type: "free_text", content: { prompt: "?" } });
    expect(item.error).not.toBeNull();

    const session = await a
      .from("sessions")
      .insert({ workspace_id: userB.workspaceId, join_code: "999999" });
    expect(session.error).not.toBeNull();

    const sessionItem = await a
      .from("session_items")
      .insert({ session_id: rowsB.sessionId, position: 1, type: "slide", status: "showing" });
    expect(sessionItem.error).not.toBeNull();

    // A job that claims A's workspace but points at B's deck.
    const job = await a.from("conversion_jobs").insert({
      deck_id: rowsB.deckId,
      workspace_id: userA.workspaceId,
      original_path: "x.pdf",
    });
    expect(job.error).not.toBeNull();

    expect(
      (await admin.from("decks").select("id").eq("workspace_id", userB.workspaceId)).data,
    ).toHaveLength(1);
    expect((await admin.from("items").select("id").eq("deck_id", rowsB.deckId)).data).toHaveLength(
      1,
    );
  });

  it("cannot update B's decks, items, sessions or responses", async () => {
    const a = userA.client;
    expect(
      (await a.from("decks").update({ title: "Hacked" }).eq("id", rowsB.deckId).select()).data ??
        [],
    ).toEqual([]);
    expect(
      (await a.from("items").update({ answer_key: null }).eq("id", rowsB.itemId).select()).data ??
        [],
    ).toEqual([]);
    expect(
      (await a.from("sessions").update({ status: "live" }).eq("id", rowsB.sessionId).select())
        .data ?? [],
    ).toEqual([]);
    expect(
      (
        await a
          .from("session_items")
          .update({ status: "revealed" })
          .eq("id", rowsB.sessionItemId)
          .select()
      ).data ?? [],
    ).toEqual([]);
    await a.from("responses").update({ is_correct: false }).eq("id", rowsB.responseId);

    const deck = await admin.from("decks").select("title").eq("id", rowsB.deckId).single();
    expect(deck.data?.title).not.toBe("Hacked");
    const item = await admin.from("items").select("answer_key").eq("id", rowsB.itemId).single();
    expect(item.data?.answer_key).not.toBeNull();
    const session = await admin
      .from("sessions")
      .select("status")
      .eq("id", rowsB.sessionId)
      .single();
    expect(session.data?.status).toBe("ended");
    const sessionItem = await admin
      .from("session_items")
      .select("status")
      .eq("id", rowsB.sessionItemId)
      .single();
    expect(sessionItem.data?.status).toBe("open");
    const response = await admin
      .from("responses")
      .select("is_correct")
      .eq("id", rowsB.responseId)
      .single();
    expect(response.data?.is_correct).toBe(true);
  });

  it("cannot move their own deck into B's workspace", async () => {
    const moved = await userA.client
      .from("decks")
      .update({ workspace_id: userB.workspaceId })
      .eq("id", rowsA.deckId);
    expect(moved.error).not.toBeNull();
  });

  it("cannot delete B's rows", async () => {
    const a = userA.client;
    await a.from("responses").delete().eq("id", rowsB.responseId);
    await a.from("participants").delete().eq("id", rowsB.participantId);
    await a.from("session_items").delete().eq("id", rowsB.sessionItemId);
    await a.from("sessions").delete().eq("id", rowsB.sessionId);
    await a.from("items").delete().eq("id", rowsB.itemId);
    await a.from("decks").delete().eq("id", rowsB.deckId);
    await a.from("workspaces").delete().eq("id", userB.workspaceId);

    for (const [table, id] of [
      ["responses", rowsB.responseId],
      ["participants", rowsB.participantId],
      ["session_items", rowsB.sessionItemId],
      ["sessions", rowsB.sessionId],
      ["items", rowsB.itemId],
      ["decks", rowsB.deckId],
      ["workspaces", userB.workspaceId],
    ] as const) {
      const still = await admin.from(table).select("id").eq("id", id);
      expect(still.data, `${table} row should survive`).toHaveLength(1);
    }
  });

  it("cannot join B's workspace or promote themselves", async () => {
    const join = await userA.client
      .from("workspace_members")
      .insert({ workspace_id: userB.workspaceId, user_id: userA.id, role: "owner" });
    expect(join.error).not.toBeNull();

    const members = await admin
      .from("workspace_members")
      .select("user_id")
      .eq("workspace_id", userB.workspaceId);
    expect(members.data).toEqual([{ user_id: userB.id }]);
  });
});

describe("presenter limits inside their own workspace", () => {
  it("can create, edit and delete their own decks and items", async () => {
    const a = userA.client;
    const deck = await a
      .from("decks")
      .insert({ workspace_id: userA.workspaceId, title: "Second deck", created_by: userA.id })
      .select("id")
      .single();
    expect(deck.error).toBeNull();
    const deckId = deck.data!.id;

    const item = await a
      .from("items")
      .insert({ deck_id: deckId, position: 0, type: "free_text", content: { prompt: "Why?" } })
      .select("id")
      .single();
    expect(item.error).toBeNull();

    const renamed = await a.from("decks").update({ title: "Renamed" }).eq("id", deckId).select();
    expect(renamed.data).toHaveLength(1);

    const removed = await a.from("decks").delete().eq("id", deckId).select();
    expect(removed.data).toHaveLength(1);
    expect((await admin.from("items").select("id").eq("deck_id", deckId)).data).toEqual([]);
  });

  it("cannot change their workspace plan", async () => {
    const result = await userA.client
      .from("workspaces")
      .update({ plan: "enterprise" })
      .eq("id", userA.workspaceId);
    expect(result.error).not.toBeNull();

    const workspace = await admin
      .from("workspaces")
      .select("plan")
      .eq("id", userA.workspaceId)
      .single();
    expect(workspace.data?.plan).toBe("free");
  });

  it("can rename their workspace", async () => {
    const result = await userA.client
      .from("workspaces")
      .update({ name: "Physics department" })
      .eq("id", userA.workspaceId)
      .select("name");
    expect(result.data).toEqual([{ name: "Physics department" }]);
  });

  it("can read responses but cannot forge or alter them", async () => {
    const a = userA.client;
    const read = await a.from("responses").select("id").eq("id", rowsA.responseId);
    expect(read.data).toHaveLength(1);

    const altered = await a
      .from("responses")
      .update({ is_correct: false })
      .eq("id", rowsA.responseId);
    expect(altered.error).not.toBeNull();

    const participant = await a.from("participants").insert({ session_id: rowsA.sessionId });
    expect(participant.error).not.toBeNull();

    const usage = await a
      .from("usage_events")
      .insert({ workspace_id: userA.workspaceId, kind: "session_started" });
    expect(usage.error).not.toBeNull();
  });

  it("cannot change a conversion job's status", async () => {
    const result = await userA.client
      .from("conversion_jobs")
      .update({ status: "done" })
      .eq("id", rowsA.jobId);
    expect(result.error).not.toBeNull();
  });
});
