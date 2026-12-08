import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminClient,
  createTestUser,
  publishableClient,
  removeTestUser,
  type TestUser,
} from "./helpers";

const admin = adminClient();
let presenter: TestUser;
let other: TestUser;

const options = [
  { id: "a", text: "Mitochondria" },
  { id: "b", text: "Nucleus" },
];

const randomCode = () => String(100000 + Math.floor(Math.random() * 900000));

// A deck of: slide, mcq, slide, mcq.
async function newDeck(user: TestUser, settings: Record<string, boolean> = {}): Promise<string> {
  const deck = await user.client
    .from("decks")
    .insert({ workspace_id: user.workspaceId, title: "Live deck", settings })
    .select("id")
    .single();
  if (deck.error) throw deck.error;
  const question = {
    type: "mcq",
    content: { prompt: "Which makes ATP?", options },
    answer_key: { correct_option_ids: ["a"], explanation: "Respiration." },
    settings: { allow_change: true },
  };
  // Bulk inserts need the same keys on every row.
  const slide = { type: "slide", content: {}, answer_key: null, settings: {} };
  const rows = [
    { position: 0, ...slide, speaker_notes: "Welcome" },
    { position: 1, ...question, speaker_notes: null },
    { position: 2, ...slide, speaker_notes: null },
    { position: 3, ...question, settings: { allow_change: false }, speaker_notes: null },
  ].map((row) => ({ deck_id: deck.data.id, ...row }));
  const items = await user.client.from("items").insert(rows);
  if (items.error) throw items.error;
  return deck.data.id;
}

async function newSession(user: TestUser, deckId: string) {
  const { data, error } = await user.client.rpc("create_session", {
    p_deck_id: deckId,
    p_join_code: randomCode(),
  });
  if (error) throw error;
  return data;
}

type Outcome = { stale: boolean; v: number; changed?: boolean };

async function act(
  user: TestUser,
  sessionId: string,
  action: string,
  v: number,
  position?: number,
) {
  const result = await user.client.rpc("session_apply_action", {
    p_session_id: sessionId,
    p_action: action,
    p_expected_version: v,
    p_position: position,
  });
  return { outcome: result.data as Outcome | null, error: result.error };
}

async function session(sessionId: string) {
  const { data } = await admin.from("sessions").select("*").eq("id", sessionId).single();
  return data!;
}

async function statuses(sessionId: string): Promise<string[]> {
  const { data } = await admin
    .from("session_items")
    .select("status")
    .eq("session_id", sessionId)
    .order("position");
  return (data ?? []).map((row) => row.status);
}

async function itemAt(sessionId: string, position: number) {
  const { data } = await admin
    .from("session_items")
    .select("*")
    .eq("session_id", sessionId)
    .eq("position", position)
    .single();
  return data!;
}

async function participant(sessionId: string): Promise<string> {
  const { data, error } = await admin
    .from("participants")
    .insert({ session_id: sessionId })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function submit(sessionId: string, participantId: string, itemId: string, optionId = "a") {
  const { data, error } = await admin.rpc("submit_response", {
    p_session_id: sessionId,
    p_participant_id: participantId,
    p_session_item_id: itemId,
    p_payload: { option_ids: [optionId] },
    p_is_correct: optionId === "a",
  });
  if (error) throw error;
  return data;
}

// Runs a list of actions in order, each with the current version.
async function run(user: TestUser, sessionId: string, ...actions: string[]) {
  for (const action of actions) {
    const { v } = { v: (await session(sessionId)).state_version };
    const { error } = await act(user, sessionId, action, v);
    if (error) throw new Error(`${action}: ${error.message}`);
  }
}

beforeAll(async () => {
  presenter = await createTestUser(admin, "live-a");
  other = await createTestUser(admin, "live-b");
});

afterAll(async () => {
  await removeTestUser(admin, presenter);
  await removeTestUser(admin, other);
});

describe("create_session", () => {
  it("snapshots the deck's items, so later edits do not change the session", async () => {
    const deckId = await newDeck(presenter);
    const created = await newSession(presenter, deckId);
    expect(created).toMatchObject({
      status: "lobby",
      state_version: 0,
      current_position: 0,
      mode: "presenter_paced",
      identity_mode: "anonymous",
      title: "Live deck",
    });
    expect(await statuses(created.id)).toEqual(["showing", "pending", "showing", "pending"]);

    // Edit and then empty the deck.
    await presenter.client
      .from("items")
      .update({ content: { prompt: "Changed", options } })
      .eq("deck_id", deckId)
      .eq("position", 1);
    await presenter.client.from("items").delete().eq("deck_id", deckId).eq("position", 3);

    const snapshot = await itemAt(created.id, 1);
    expect((snapshot.content as { prompt: string }).prompt).toBe("Which makes ATP?");
    expect(snapshot.answer_key).toEqual({ correct_option_ids: ["a"], explanation: "Respiration." });
    expect(await statuses(created.id)).toHaveLength(4);
    expect((await itemAt(created.id, 0)).speaker_notes).toBe("Welcome");
  });

  it("refuses an empty deck and another presenter's deck", async () => {
    const empty = await presenter.client
      .from("decks")
      .insert({ workspace_id: presenter.workspaceId })
      .select("id")
      .single();
    const first = await presenter.client.rpc("create_session", {
      p_deck_id: empty.data!.id,
      p_join_code: randomCode(),
    });
    expect(first.error?.message).toContain("deck_empty");

    const deckId = await newDeck(presenter);
    const second = await other.client.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: randomCode(),
    });
    expect(second.error?.message).toContain("deck_not_found");
  });

  it("keeps join codes unique among running sessions and frees them when one ends", async () => {
    const deckId = await newDeck(presenter);
    const code = randomCode();
    const first = await presenter.client.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: code,
    });
    expect(first.error).toBeNull();

    const clash = await presenter.client.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: code,
    });
    expect(clash.error?.code).toBe("23505");
    // A collision leaves nothing behind.
    const count = await admin
      .from("sessions")
      .select("id", { count: "exact", head: true })
      .eq("join_code", code);
    expect(count.count).toBe(1);

    await run(presenter, first.data!.id, "end");
    const reused = await presenter.client.rpc("create_session", {
      p_deck_id: deckId,
      p_join_code: code,
    });
    expect(reused.error).toBeNull();
  });

  it("rejects a code that starts with 0 or is not 6 digits", async () => {
    const deckId = await newDeck(presenter);
    for (const bad of ["012345", "12345", "1234567", "12a456"]) {
      const result = await presenter.client.rpc("create_session", {
        p_deck_id: deckId,
        p_join_code: bad,
      });
      expect(result.error, bad).not.toBeNull();
    }
  });
});

describe("session_apply_action", () => {
  it("two identical actions with the same expected version advance the deck only once", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start");
    const before = await session(created.id);
    expect(before.current_position).toBe(0);

    const [first, second] = await Promise.all([
      act(presenter, created.id, "next", before.state_version),
      act(presenter, created.id, "next", before.state_version),
    ]);
    const outcomes = [first.outcome, second.outcome];
    expect(outcomes.filter((outcome) => outcome?.stale === false)).toHaveLength(1);
    expect(outcomes.filter((outcome) => outcome?.stale === true)).toHaveLength(1);

    const after = await session(created.id);
    expect(after.current_position).toBe(1);
    expect(after.state_version).toBe(before.state_version + 1);

    // A third, late repeat is also harmless.
    const late = await act(presenter, created.id, "next", before.state_version);
    expect(late.outcome).toEqual({ stale: true, v: after.state_version });
    expect((await session(created.id)).current_position).toBe(1);
  });

  it("walks the whole state machine", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    const id = created.id;

    await run(presenter, id, "start");
    expect(await session(id)).toMatchObject({ status: "live", current_position: 0 });
    expect((await session(id)).started_at).not.toBeNull();

    // Arriving on a pending question opens it.
    await run(presenter, id, "next");
    expect(await statuses(id)).toEqual(["showing", "open", "showing", "pending"]);
    expect((await itemAt(id, 1)).opened_at).not.toBeNull();

    await run(presenter, id, "close");
    expect((await itemAt(id, 1)).status).toBe("closed");
    await run(presenter, id, "open");
    expect((await itemAt(id, 1)).status).toBe("open");
    await run(presenter, id, "reveal");
    expect((await itemAt(id, 1)).status).toBe("revealed");

    // Moving away and back restores the stored status.
    await run(presenter, id, "next", "prev");
    expect((await session(id)).current_position).toBe(1);
    expect((await itemAt(id, 1)).status).toBe("revealed");
    expect((await session(id)).max_position_reached).toBe(2);

    // goto jumps and clamps.
    const v = (await session(id)).state_version;
    await act(presenter, id, "goto", v, 99);
    expect((await session(id)).current_position).toBe(3);
    expect((await itemAt(id, 3)).status).toBe("open");

    const toggled = (await session(id)).results_on_screen;
    await run(presenter, id, "toggle_results_on_screen");
    expect((await session(id)).results_on_screen).toBe(!toggled);

    // Ending closes anything still open.
    await run(presenter, id, "end");
    expect(await session(id)).toMatchObject({ status: "ended" });
    expect((await itemAt(id, 3)).status).toBe("closed");
    expect((await session(id)).ended_at).not.toBeNull();
  });

  it("does not bump the version when nothing changes", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start");
    const before = (await session(created.id)).state_version;
    const { outcome } = await act(presenter, created.id, "prev", before);
    expect(outcome).toEqual({ stale: false, v: before, changed: false });
  });

  it("rejects actions that make no sense in the current state", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    const id = created.id;
    expect((await act(presenter, id, "next", 0)).error?.message).toContain("invalid_action");
    expect((await act(presenter, id, "dance", 0)).error?.message).toContain("unknown_action");

    await run(presenter, id, "start");
    const onSlide = (await session(id)).state_version;
    expect((await act(presenter, id, "close", onSlide)).error?.message).toContain("invalid_action");
    expect((await act(presenter, id, "start", onSlide)).error?.message).toContain("invalid_action");

    await run(presenter, id, "next", "reveal");
    const revealed = (await session(id)).state_version;
    // A revealed question cannot be reopened.
    expect((await act(presenter, id, "open", revealed)).error?.message).toContain("invalid_action");
    expect((await session(id)).state_version).toBe(revealed);

    await run(presenter, id, "end");
    const ended = (await session(id)).state_version;
    expect((await act(presenter, id, "next", ended)).error?.message).toContain("session_ended");
  });

  it("leaves questions pending when the deck turns auto open off", async () => {
    const created = await newSession(presenter, await newDeck(presenter, { auto_open: false }));
    await run(presenter, created.id, "start", "next");
    expect((await itemAt(created.id, 1)).status).toBe("pending");
    await run(presenter, created.id, "open");
    expect((await itemAt(created.id, 1)).status).toBe("open");
  });

  it("only the owning workspace can act on or read a session", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    const attempt = await act(other, created.id, "start", 0);
    expect(attempt.error?.message).toContain("session_not_found");
    expect((await session(created.id)).status).toBe("lobby");

    const anon = await publishableClient().rpc("session_apply_action", {
      p_session_id: created.id,
      p_action: "start",
      p_expected_version: 0,
    });
    expect(anon.error).not.toBeNull();
    expect((await session(created.id)).status).toBe("lobby");
  });
});

describe("submit_response", () => {
  it("accepts an answer to the current open question and replaces it on change", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start", "next");
    const item = await itemAt(created.id, 1);
    const p = await participant(created.id);

    expect(await submit(created.id, p, item.id, "b")).toBe("ok");
    expect(await submit(created.id, p, item.id, "a")).toBe("ok");

    const rows = await admin
      .from("responses")
      .select("payload, is_correct")
      .eq("participant_id", p);
    expect(rows.data).toEqual([{ payload: { option_ids: ["a"] }, is_correct: true }]);
  });

  it("rejects a closed item, a revealed item and a pending item", async () => {
    const created = await newSession(presenter, await newDeck(presenter, { auto_open: false }));
    await run(presenter, created.id, "start", "next");
    const item = await itemAt(created.id, 1);
    const p = await participant(created.id);

    expect(await submit(created.id, p, item.id)).toBe("item_not_open"); // pending
    await run(presenter, created.id, "open", "close");
    expect(await submit(created.id, p, item.id)).toBe("item_not_open"); // closed
    await run(presenter, created.id, "reveal");
    expect(await submit(created.id, p, item.id)).toBe("item_not_open"); // revealed

    const rows = await admin.from("responses").select("id").eq("participant_id", p);
    expect(rows.data).toEqual([]);
  });

  it("rejects an item that is not the current one, even if it is open", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start", "next", "next");
    // Position 1 was opened and left open. The presenter is now on the slide at 2.
    const left = await itemAt(created.id, 1);
    expect(left.status).toBe("open");
    const p = await participant(created.id);
    expect(await submit(created.id, p, left.id)).toBe("not_current_item");

    const later = await itemAt(created.id, 3);
    expect(await submit(created.id, p, later.id)).toBe("not_current_item");
    const slide = await itemAt(created.id, 2);
    expect(await submit(created.id, p, slide.id)).toBe("not_a_question");
  });

  it("rejects the lobby, an ended session, strangers and items from another session", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    const item = await itemAt(created.id, 1);
    const p = await participant(created.id);
    expect(await submit(created.id, p, item.id)).toBe("session_not_live");

    await run(presenter, created.id, "start", "next");
    const elsewhere = await newSession(presenter, await newDeck(presenter));
    const stranger = await participant(elsewhere.id);
    expect(await submit(created.id, stranger, item.id)).toBe("not_a_participant");
    const foreignItem = await itemAt(elsewhere.id, 1);
    expect(await submit(created.id, p, foreignItem.id)).toBe("item_not_in_session");

    await run(presenter, created.id, "end");
    expect(await submit(created.id, p, item.id)).toBe("session_not_live");
  });

  it("refuses a second answer when the question does not allow changes", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    const v = (await session(created.id)).state_version;
    await act(presenter, created.id, "start", v);
    await act(presenter, created.id, "goto", v + 1, 3);
    const item = await itemAt(created.id, 3);
    expect(item.status).toBe("open");
    const p = await participant(created.id);

    expect(await submit(created.id, p, item.id, "b")).toBe("ok");
    expect(await submit(created.id, p, item.id, "a")).toBe("change_not_allowed");
    const rows = await admin.from("responses").select("payload").eq("participant_id", p);
    expect(rows.data).toEqual([{ payload: { option_ids: ["b"] } }]);
  });

  it("cannot be called by a presenter or with the publishable key", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start", "next");
    const item = await itemAt(created.id, 1);
    const p = await participant(created.id);
    const args = {
      p_session_id: created.id,
      p_participant_id: p,
      p_session_item_id: item.id,
      p_payload: { option_ids: ["a"] },
      p_is_correct: true,
    };
    expect((await presenter.client.rpc("submit_response", args)).error).not.toBeNull();
    expect((await publishableClient().rpc("submit_response", args)).error).not.toBeNull();

    const raw = { p_session_id: created.id, p_participant_id: p };
    expect((await presenter.client.rpc("participant_state_raw", raw)).error).not.toBeNull();
    expect((await publishableClient().rpc("participant_state_raw", raw)).error).not.toBeNull();
  });
});

describe("item_results", () => {
  it("counts answers per option and is closed to other presenters", async () => {
    const created = await newSession(presenter, await newDeck(presenter));
    await run(presenter, created.id, "start", "next");
    const item = await itemAt(created.id, 1);
    for (const choice of ["a", "a", "b"]) {
      await submit(created.id, await participant(created.id), item.id, choice);
    }

    const mine = await presenter.client.rpc("item_results", { p_session_item_id: item.id });
    expect(mine.data).toEqual({ total: 3, counts: { a: 2, b: 1 } });

    const theirs = await other.client.rpc("item_results", { p_session_item_id: item.id });
    expect(theirs.data).toBeNull();
    const anon = await publishableClient().rpc("item_results", { p_session_item_id: item.id });
    expect(anon.error).not.toBeNull();
  });
});
