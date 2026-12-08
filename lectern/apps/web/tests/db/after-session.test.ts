import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createTestUser, removeTestUser, type TestUser } from "./helpers";

// Report, export, "I'm lost" and deletion (Phase 7).

const admin = adminClient();
let presenter: TestUser;
let other: TestUser;

const randomCode = () => String(100000 + Math.floor(Math.random() * 900000));
const options = [
  { id: "a", text: "A" },
  { id: "b", text: "B" },
];

type Seeded = {
  sessionId: string;
  items: { id: string; position: number }[];
  people: string[];
};

// A session with a known set of answers: slide, marked question, free text,
// slide. Three people join. Amara and Ben answer, Chidi does not.
async function seed(identity: "anonymous" | "named" = "named"): Promise<Seeded> {
  const deck = await presenter.client
    .from("decks")
    .insert({ workspace_id: presenter.workspaceId, title: "Seeded" })
    .select("id")
    .single();
  if (deck.error) throw deck.error;
  const inserted = await presenter.client.from("items").insert([
    { deck_id: deck.data.id, position: 0, type: "slide", content: {}, extracted_text: "Intro" },
    {
      deck_id: deck.data.id,
      position: 1,
      type: "mcq",
      content: { prompt: "First", options },
      answer_key: { correct_option_ids: ["a"] },
    },
    { deck_id: deck.data.id, position: 2, type: "free_text", content: { prompt: "Second" } },
    { deck_id: deck.data.id, position: 3, type: "slide", content: {} },
  ]);
  if (inserted.error) throw inserted.error;

  const created = await presenter.client.rpc("create_session", {
    p_deck_id: deck.data.id,
    p_join_code: randomCode(),
    p_identity_mode: identity,
  });
  if (created.error) throw created.error;
  const sessionId = created.data.id;
  const { data: items } = await admin
    .from("session_items")
    .select("id, position")
    .eq("session_id", sessionId)
    .order("position");

  const people: string[] = [];
  for (const name of ["Amara", "Ben", "Chidi"]) {
    const joined = await admin
      .from("participants")
      .insert({ session_id: sessionId, display_name: identity === "named" ? name : null })
      .select("id")
      .single();
    if (joined.error) throw joined.error;
    people.push(joined.data.id);
    await admin.from("usage_events").insert({
      workspace_id: presenter.workspaceId,
      kind: "participant_joined",
      meta: { session_id: sessionId },
    });
  }
  return { sessionId, items: items!, people };
}

let version = 0;
async function act(sessionId: string, action: string) {
  const { data, error } = await presenter.client.rpc("session_apply_action", {
    p_session_id: sessionId,
    p_action: action,
    p_expected_version: version,
  });
  if (error) throw error;
  version = (data as { v: number }).v;
}

async function submit(
  s: Seeded,
  person: number,
  item: number,
  payload: Record<string, string | string[]>,
  isCorrect: boolean | null,
) {
  const { data, error } = await admin.rpc("submit_response", {
    p_session_id: s.sessionId,
    p_participant_id: s.people[person]!,
    p_session_item_id: s.items[item]!.id,
    p_payload: payload,
    p_is_correct: isCorrect as boolean,
  });
  if (error) throw error;
  expect(data).toBe("ok");
}

const lost = async (s: Seeded, person: number) =>
  (
    await admin.rpc("toggle_lost", {
      p_session_id: s.sessionId,
      p_participant_id: s.people[person]!,
    })
  ).data as { flagged?: boolean; error?: string };

// Runs the seeded session to its end with a known set of answers and flags.
async function play(s: Seeded) {
  version = 0;
  await act(s.sessionId, "start"); // On the first slide.
  expect(await lost(s, 0)).toEqual({ flagged: true });
  expect(await lost(s, 1)).toEqual({ flagged: true });
  expect(await lost(s, 2)).toEqual({ flagged: true });
  expect(await lost(s, 2)).toEqual({ flagged: false }); // Chidi changes his mind.
  await act(s.sessionId, "next"); // The marked question.
  expect(await lost(s, 0)).toEqual({ error: "not_a_slide" });
  await submit(s, 0, 1, { option_ids: ["a"] }, true);
  await submit(s, 1, 1, { option_ids: ["b"] }, false);
  await act(s.sessionId, "next"); // Free text.
  await submit(s, 0, 2, { text: "Amara's thought" }, null);
  await act(s.sessionId, "next"); // The last slide.
  expect(await lost(s, 1)).toEqual({ flagged: true });
  await act(s.sessionId, "end");
  expect(await lost(s, 1)).toEqual({ error: "session_not_live" });
}

beforeAll(async () => {
  presenter = await createTestUser(admin, "after-a");
  other = await createTestUser(admin, "after-b");
});

afterAll(async () => {
  await removeTestUser(admin, presenter);
  await removeTestUser(admin, other);
});

type Report = {
  participant_count: number;
  active_count: number;
  items: {
    position: number;
    type: string;
    label: string | null;
    response_count: number;
    correct_count: number;
    lost_count: number;
    results: { total: number; counts?: Record<string, number> } | null;
  }[];
  participants: { name: string | null; answered: number; marked: number; correct: number }[] | null;
};

describe("session_report", () => {
  it("matches the raw responses of a seeded session", async () => {
    const s = await seed();
    await play(s);
    const { data, error } = await presenter.client.rpc("session_report", {
      p_session_id: s.sessionId,
    });
    expect(error).toBeNull();
    const report = data as Report;

    expect(report.participant_count).toBe(3);
    expect(report.active_count).toBe(2);
    expect(report.items.map((item) => item.type)).toEqual(["slide", "mcq", "free_text", "slide"]);
    expect(report.items.map((item) => item.response_count)).toEqual([0, 2, 1, 0]);
    expect(report.items.map((item) => item.correct_count)).toEqual([0, 1, 0, 0]);
    expect(report.items.map((item) => item.lost_count)).toEqual([2, 0, 0, 1]);
    expect(report.items[0]!.label).toBe("Intro");
    expect(report.items[0]!.results).toBeNull();
    expect(report.items[1]!.results).toMatchObject({ total: 2, counts: { a: 1, b: 1 } });
    expect(report.items[2]!.results).toMatchObject({ total: 1 });

    // The same numbers, counted straight from the tables.
    const { count: responses } = await admin
      .from("responses")
      .select("id", { count: "exact", head: true })
      .eq("session_id", s.sessionId);
    expect(report.items.reduce((sum, item) => sum + item.response_count, 0)).toBe(responses);

    expect(report.participants).toEqual([
      expect.objectContaining({ name: "Amara", answered: 2, marked: 1, correct: 1 }),
      expect.objectContaining({ name: "Ben", answered: 1, marked: 1, correct: 0 }),
      expect.objectContaining({ name: "Chidi", answered: 0, marked: 0, correct: 0 }),
    ]);
  });

  it("has no participant table for an anonymous session", async () => {
    const s = await seed("anonymous");
    const { data } = await presenter.client.rpc("session_report", { p_session_id: s.sessionId });
    expect((data as Report).participants).toBeNull();
  });

  it("returns nothing to another workspace", async () => {
    const s = await seed();
    const { data } = await other.client.rpc("session_report", { p_session_id: s.sessionId });
    expect(data).toBeNull();
  });
});

describe("session_export", () => {
  type Export = {
    rows: { position: number; participant: string; is_correct: boolean | null }[];
  };

  it("has one row for each response, in item then joining order", async () => {
    const s = await seed();
    await play(s);
    const { data } = await presenter.client.rpc("session_export", { p_session_id: s.sessionId });
    const rows = (data as Export).rows;
    expect(rows.map((row) => [row.position, row.participant, row.is_correct])).toEqual([
      [1, "Amara", true],
      [1, "Ben", false],
      [2, "Amara", null],
    ]);
  });

  it("labels people by number in an anonymous session", async () => {
    const s = await seed("anonymous");
    await play(s);
    const { data } = await presenter.client.rpc("session_export", { p_session_id: s.sessionId });
    expect((data as Export).rows.map((row) => row.participant)).toEqual([
      "Participant 1",
      "Participant 2",
      "Participant 1",
    ]);
  });

  it("returns nothing to another workspace", async () => {
    const s = await seed();
    const { data } = await other.client.rpc("session_export", { p_session_id: s.sessionId });
    expect(data).toBeNull();
  });
});

describe("toggle_lost", () => {
  it("is not callable by presenters and does not move the version", async () => {
    const s = await seed();
    version = 0;
    await act(s.sessionId, "start");
    const refused = await presenter.client.rpc("toggle_lost", {
      p_session_id: s.sessionId,
      p_participant_id: s.people[0]!,
    });
    expect(refused.error).not.toBeNull();

    await lost(s, 0);
    const { data: session } = await admin
      .from("sessions")
      .select("state_version")
      .eq("id", s.sessionId)
      .single();
    expect(session!.state_version).toBe(version);
  });

  it("refuses someone who is not in the session", async () => {
    const s = await seed();
    const elsewhere = await seed();
    version = 0;
    await act(s.sessionId, "start");
    const { data } = await admin.rpc("toggle_lost", {
      p_session_id: s.sessionId,
      p_participant_id: elsewhere.people[0]!,
    });
    expect(data).toEqual({ error: "not_a_participant" });
  });
});

describe("delete_session", () => {
  const rowsLeft = async (s: Seeded) => {
    const itemIds = s.items.map((item) => item.id);
    const counts = await Promise.all([
      admin.from("sessions").select("id", { count: "exact", head: true }).eq("id", s.sessionId),
      admin
        .from("session_items")
        .select("id", { count: "exact", head: true })
        .eq("session_id", s.sessionId),
      admin
        .from("participants")
        .select("id", { count: "exact", head: true })
        .eq("session_id", s.sessionId),
      admin
        .from("responses")
        .select("id", { count: "exact", head: true })
        .eq("session_id", s.sessionId),
      admin
        .from("confusion_flags")
        .select("participant_id", { count: "exact", head: true })
        .in("session_item_id", itemIds),
      admin
        .from("usage_events")
        .select("id", { count: "exact", head: true })
        .eq("meta->>session_id", s.sessionId),
    ]);
    return counts.map((result) => result.count);
  };

  it("leaves no rows referencing the session", async () => {
    const s = await seed();
    await play(s);
    expect((await rowsLeft(s)).every((count) => (count ?? 0) > 0)).toBe(true);
    const events = async () =>
      (
        await admin
          .from("usage_events")
          .select("id", { count: "exact", head: true })
          .eq("workspace_id", presenter.workspaceId)
      ).count;
    const before = await events();

    const { data, error } = await presenter.client.rpc("delete_session", {
      p_session_id: s.sessionId,
    });
    expect(error).toBeNull();
    expect(data).toBe(true);
    expect(await rowsLeft(s)).toEqual([0, 0, 0, 0, 0, 0]);
    // Metering records are kept, without their pointer to the session.
    expect(await events()).toBe(before);
  });

  it("does nothing for a presenter from another workspace", async () => {
    const s = await seed();
    const { data } = await other.client.rpc("delete_session", { p_session_id: s.sessionId });
    expect(data).toBe(false);
    expect((await rowsLeft(s))[0]).toBe(1);
  });
});
