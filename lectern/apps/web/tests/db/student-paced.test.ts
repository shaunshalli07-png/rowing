import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminClient, createTestUser, removeTestUser, type TestUser } from "./helpers";

// Student-paced sessions and session options (Phase 6).

const admin = adminClient();
let presenter: TestUser;
let other: TestUser;

const randomCode = () => String(100000 + Math.floor(Math.random() * 900000));
const options = [
  { id: "a", text: "A" },
  { id: "b", text: "B" },
];

async function deck() {
  const created = await presenter.client
    .from("decks")
    .insert({ workspace_id: presenter.workspaceId, title: "Paced deck" })
    .select("id")
    .single();
  if (created.error) throw created.error;
  const items = await presenter.client.from("items").insert([
    { deck_id: created.data.id, position: 0, type: "slide", content: {} },
    {
      deck_id: created.data.id,
      position: 1,
      type: "mcq",
      content: { prompt: "First", options },
      answer_key: { correct_option_ids: ["a"] },
    },
    {
      deck_id: created.data.id,
      position: 2,
      type: "free_text",
      content: { prompt: "Second" },
    },
  ]);
  if (items.error) throw items.error;
  return created.data.id;
}

async function session(overrides: Record<string, unknown> = {}) {
  const created = await presenter.client.rpc("create_session", {
    p_deck_id: await deck(),
    p_join_code: randomCode(),
    p_mode: "student_paced",
    ...overrides,
  });
  if (created.error) throw created.error;
  const { data: items } = await admin
    .from("session_items")
    .select("id, position, status")
    .eq("session_id", created.data.id)
    .order("position");
  return { session: created.data, items: items! };
}

const act = (sessionId: string, action: string, version: number) =>
  presenter.client.rpc("session_apply_action", {
    p_session_id: sessionId,
    p_action: action,
    p_expected_version: version,
  });

async function join(sessionId: string, name: string | null = null) {
  const joined = await admin
    .from("participants")
    .insert({ session_id: sessionId, display_name: name })
    .select("id")
    .single();
  if (joined.error) throw joined.error;
  return joined.data.id;
}

async function submit(
  sessionId: string,
  participantId: string,
  itemId: string,
  payload: Record<string, string | string[]>,
  isCorrect: boolean | null,
) {
  const { data, error } = await admin.rpc("submit_response", {
    p_session_id: sessionId,
    p_participant_id: participantId,
    p_session_item_id: itemId,
    p_payload: payload,
    p_is_correct: isCorrect as boolean,
  });
  if (error) throw error;
  return data;
}

beforeAll(async () => {
  presenter = await createTestUser(admin, "paced-presenter");
  other = await createTestUser(admin, "paced-other");
});

afterAll(async () => {
  await removeTestUser(admin, presenter);
  await removeTestUser(admin, other);
});

describe("create_session options", () => {
  it("defaults to presenter-paced, anonymous, no instant feedback", async () => {
    const created = await presenter.client.rpc("create_session", {
      p_deck_id: await deck(),
      p_join_code: randomCode(),
    });
    expect(created.error).toBeNull();
    expect(created.data).toMatchObject({ mode: "presenter_paced", identity_mode: "anonymous" });
    expect(created.data!.settings).toMatchObject({ instant_feedback: false });
  });

  it("stores the chosen mode, identity mode and instant feedback", async () => {
    const { session: s } = await session({ p_identity_mode: "named", p_instant_feedback: true });
    expect(s).toMatchObject({ mode: "student_paced", identity_mode: "named" });
    expect(s.settings).toMatchObject({ instant_feedback: true });
  });

  it("ignores instant feedback for a presenter-paced session", async () => {
    const { session: s } = await session({ p_mode: "presenter_paced", p_instant_feedback: true });
    expect(s.settings).toMatchObject({ instant_feedback: false });
  });

  it("rejects an unknown mode", async () => {
    const created = await presenter.client.rpc("create_session", {
      p_deck_id: await deck(),
      p_join_code: randomCode(),
      p_mode: "free_for_all",
    });
    expect(created.error).not.toBeNull();
  });
});

describe("student-paced actions", () => {
  it("opens every question at the start and refuses navigation", async () => {
    const { session: s } = await session();
    expect((await act(s.id, "start", 0)).error).toBeNull();
    const { data: items } = await admin
      .from("session_items")
      .select("type, status")
      .eq("session_id", s.id)
      .order("position");
    expect(items!.map((item) => item.status)).toEqual(["showing", "open", "open"]);

    for (const action of ["next", "open", "close", "reveal"]) {
      expect((await act(s.id, action, 1)).error?.message).toContain("invalid_action");
    }
  });

  it("locks every answer when the activity ends", async () => {
    const { session: s, items } = await session();
    await act(s.id, "start", 0);
    const participant = await join(s.id);
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["a"] }, true)).toBe("ok");
    expect((await act(s.id, "end", 1)).error).toBeNull();
    expect(await submit(s.id, participant, items[2]!.id, { text: "Late" }, null)).toBe(
      "session_not_live",
    );
  });
});

describe("student-paced answers", () => {
  it("takes answers in any order, allows changes and records the position", async () => {
    const { session: s, items } = await session();
    await act(s.id, "start", 0);
    const participant = await join(s.id);
    expect(await submit(s.id, participant, items[2]!.id, { text: "Hello" }, null)).toBe("ok");
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["b"] }, false)).toBe("ok");
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["a"] }, true)).toBe("ok");
    expect(await submit(s.id, participant, items[0]!.id, { text: "x" }, null)).toBe(
      "not_a_question",
    );
    const { data: row } = await admin
      .from("participants")
      .select("paced_position")
      .eq("id", participant)
      .single();
    expect(row!.paced_position).toBe(1);
  });

  it("refuses answers before the start", async () => {
    const { session: s, items } = await session();
    const participant = await join(s.id);
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["a"] }, true)).toBe(
      "session_not_live",
    );
  });

  it("refuses answers from a participant who has finished", async () => {
    const { session: s, items } = await session();
    await act(s.id, "start", 0);
    const participant = await join(s.id);
    await admin
      .from("participants")
      .update({ finished_at: new Date().toISOString() })
      .eq("id", participant);
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["a"] }, true)).toBe(
      "already_finished",
    );
  });

  it("makes an answer final when instant feedback is on", async () => {
    const { session: s, items } = await session({ p_instant_feedback: true });
    await act(s.id, "start", 0);
    const participant = await join(s.id);
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["b"] }, false)).toBe("ok");
    expect(await submit(s.id, participant, items[1]!.id, { option_ids: ["a"] }, true)).toBe(
      "change_not_allowed",
    );
  });
});

describe("session_progress", () => {
  it("shows each participant's cells, in joining order, with names only when named", async () => {
    const { session: s, items } = await session({ p_identity_mode: "named" });
    await act(s.id, "start", 0);
    const amara = await join(s.id, "Amara");
    const ben = await join(s.id, "Ben");
    await submit(s.id, amara, items[1]!.id, { option_ids: ["a"] }, true);
    await submit(s.id, amara, items[2]!.id, { text: "Hello" }, null);
    await submit(s.id, ben, items[1]!.id, { option_ids: ["b"] }, false);
    await admin
      .from("participants")
      .update({ finished_at: new Date().toISOString() })
      .eq("id", amara);

    const { data, error } = await presenter.client.rpc("session_progress", { p_session_id: s.id });
    expect(error).toBeNull();
    const grid = data as {
      questions: { id: string; marked: boolean }[];
      participants: { name: string | null; finished: boolean; cells: Record<string, string> }[];
    };
    expect(grid.questions.map((question) => question.id)).toEqual([items[1]!.id, items[2]!.id]);
    expect(grid.questions.map((question) => question.marked)).toEqual([true, false]);
    expect(grid.participants).toHaveLength(2);
    expect(grid.participants[0]).toMatchObject({
      name: "Amara",
      finished: true,
      cells: { [items[1]!.id]: "correct", [items[2]!.id]: "answered" },
    });
    expect(grid.participants[1]).toMatchObject({
      name: "Ben",
      finished: false,
      cells: { [items[1]!.id]: "incorrect" },
    });
  });

  it("never returns a name for an anonymous session", async () => {
    const { session: s } = await session();
    await join(s.id);
    const { data } = await presenter.client.rpc("session_progress", { p_session_id: s.id });
    const grid = data as { participants: { name: string | null; number: number }[] };
    expect(grid.participants).toEqual([expect.objectContaining({ name: null, number: 1 })]);
  });

  it("returns nothing to a presenter from another workspace", async () => {
    const { session: s } = await session();
    const { data } = await other.client.rpc("session_progress", { p_session_id: s.id });
    expect(data).toBeNull();
  });
});

describe("paced_state_raw", () => {
  it("is not callable by presenters or the public", async () => {
    const { session: s } = await session();
    const participant = await join(s.id);
    const { error } = await presenter.client.rpc("paced_state_raw", {
      p_session_id: s.id,
      p_participant_id: participant,
    });
    expect(error).not.toBeNull();
  });
});
