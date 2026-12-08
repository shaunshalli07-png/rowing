import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Json } from "@lectern/shared";
import {
  adminClient,
  createTestUser,
  publishableClient,
  removeTestUser,
  type TestUser,
} from "./helpers";

// Results and moderation for the question types added in Phase 5.

const admin = adminClient();
let presenter: TestUser;
let other: TestUser;

const randomCode = () => String(100000 + Math.floor(Math.random() * 900000));

type Bag = NonNullable<Json>;

async function sessionWith(type: string, content: Bag, settings: Bag = {}) {
  const deck = await presenter.client
    .from("decks")
    .insert({ workspace_id: presenter.workspaceId, title: "Results deck" })
    .select("id")
    .single();
  if (deck.error) throw deck.error;
  const item = await presenter.client
    .from("items")
    .insert({ deck_id: deck.data.id, position: 0, type, content, settings });
  if (item.error) throw item.error;
  const created = await presenter.client.rpc("create_session", {
    p_deck_id: deck.data.id,
    p_join_code: randomCode(),
  });
  if (created.error) throw created.error;
  const started = await presenter.client.rpc("session_apply_action", {
    p_session_id: created.data.id,
    p_action: "start",
    p_expected_version: 0,
  });
  if (started.error) throw started.error;
  const { data: sessionItem } = await admin
    .from("session_items")
    .select("id")
    .eq("session_id", created.data.id)
    .single();
  return { sessionId: created.data.id, itemId: sessionItem!.id };
}

async function answer(sessionId: string, itemId: string, payload: Bag) {
  const joined = await admin
    .from("participants")
    .insert({ session_id: sessionId })
    .select("id")
    .single();
  if (joined.error) throw joined.error;
  const { data, error } = await admin.rpc("submit_response", {
    p_session_id: sessionId,
    p_participant_id: joined.data.id,
    p_session_item_id: itemId,
    p_payload: payload,
    p_is_correct: null as unknown as boolean,
  });
  if (error) throw error;
  expect(data).toBe("ok");
  return joined.data.id;
}

const results = async (itemId: string, includeHidden = false) => {
  const { data, error } = await presenter.client.rpc("item_results", {
    p_session_item_id: itemId,
    p_include_hidden: includeHidden,
  });
  if (error) throw error;
  return data as Record<string, unknown>;
};

const version = async (sessionId: string) =>
  (await admin.from("sessions").select("state_version").eq("id", sessionId).single()).data!
    .state_version;

beforeAll(async () => {
  presenter = await createTestUser(admin, "results-a");
  other = await createTestUser(admin, "results-b");
});

afterAll(async () => {
  await removeTestUser(admin, presenter);
  await removeTestUser(admin, other);
});

describe("item_results", () => {
  it("gives the distribution and mean of a rating", async () => {
    const { sessionId, itemId } = await sessionWith("rating", { prompt: "Sure?", min: 1, max: 5 });
    expect(await results(itemId)).toEqual({ total: 0, mean: null, counts: {} });
    for (const value of [5, 4, 4, 2]) await answer(sessionId, itemId, { value });
    expect(await results(itemId)).toEqual({
      total: 4,
      mean: 3.75,
      counts: { "2": 1, "4": 2, "5": 1 },
    });
  });

  it("groups word cloud entries, counting each participant once per word", async () => {
    const { sessionId, itemId } = await sessionWith("word_cloud", { prompt: "One word" });
    await answer(sessionId, itemId, { entries: ["atp", "glucose"] });
    await answer(sessionId, itemId, { entries: ["ATP ", "  Krebs   cycle"] });
    // The same word twice from one person is one vote.
    await answer(sessionId, itemId, { entries: ["atp", "Atp"] });
    expect(await results(itemId)).toEqual({
      total: 3,
      words: [
        { text: "atp", n: 3 },
        { text: "glucose", n: 1 },
        { text: "krebs cycle", n: 1 },
      ],
    });
  });

  it("returns at most 60 words", async () => {
    const { sessionId, itemId } = await sessionWith("word_cloud", { prompt: "Many" });
    for (let start = 0; start < 70; start += 5) {
      await answer(sessionId, itemId, {
        entries: Array.from({ length: 5 }, (_, index) => `word${start + index}`),
      });
    }
    const { words } = (await results(itemId)) as { words: unknown[] };
    expect(words).toHaveLength(60);
  });

  it("lists free text newest first", async () => {
    const { sessionId, itemId } = await sessionWith("free_text", { prompt: "Unclear?" });
    await answer(sessionId, itemId, { text: "First" });
    await answer(sessionId, itemId, { text: "<b>Second</b>" });
    const { total, entries } = (await results(itemId)) as {
      total: number;
      entries: { id: string; text: string }[];
    };
    expect(total).toBe(2);
    expect(entries.map((entry) => entry.text)).toEqual(["<b>Second</b>", "First"]);
    expect(Object.keys(entries[0]!).sort()).toEqual(["id", "text"]);
  });
});

describe("moderate_entry", () => {
  const moderate = (
    client: TestUser["client"],
    sessionId: string,
    itemId: string,
    hidden: boolean,
    target: { p_response_id?: string; p_word?: string },
  ) =>
    client.rpc("moderate_entry", {
      p_session_id: sessionId,
      p_session_item_id: itemId,
      p_hidden: hidden,
      ...target,
    });

  it("hides a free text answer from everyone but the console, and shows it again", async () => {
    const { sessionId, itemId } = await sessionWith("free_text", { prompt: "Unclear?" });
    await answer(sessionId, itemId, { text: "Fine" });
    await answer(sessionId, itemId, { text: "Rude" });
    const before = await version(sessionId);
    const all = (await results(itemId)) as { entries: { id: string; text: string }[] };
    const rude = all.entries.find((entry) => entry.text === "Rude")!;

    const hidden = await moderate(presenter.client, sessionId, itemId, true, {
      p_response_id: rude.id,
    });
    expect(hidden.error).toBeNull();
    // The version moves on, so every screen fetches the change.
    expect(hidden.data).toBe(before + 1);
    expect(await version(sessionId)).toBe(before + 1);

    expect(await results(itemId)).toEqual({
      total: 2,
      entries: [{ id: expect.any(String), text: "Fine" }],
    });
    const forConsole = (await results(itemId, true)) as {
      entries: { text: string; hidden: boolean }[];
    };
    expect(forConsole.entries.map((entry) => [entry.text, entry.hidden])).toEqual([
      ["Rude", true],
      ["Fine", false],
    ]);

    // What a participant is sent after reveal goes through the same function.
    const raw = await admin.rpc("participant_state_raw", {
      p_session_id: sessionId,
      p_participant_id: "11111111-1111-4111-8111-111111111111",
    });
    expect(JSON.stringify(raw.data)).not.toContain("Rude");

    await moderate(presenter.client, sessionId, itemId, false, { p_response_id: rude.id });
    expect(((await results(itemId)) as { entries: unknown[] }).entries).toHaveLength(2);
  });

  it("hides a word however it was typed", async () => {
    const { sessionId, itemId } = await sessionWith("word_cloud", { prompt: "One word" });
    await answer(sessionId, itemId, { entries: ["atp", "rude word"] });
    await answer(sessionId, itemId, { entries: ["rude word"] });

    await moderate(presenter.client, sessionId, itemId, true, { p_word: "  Rude   WORD " });
    expect(await results(itemId)).toEqual({ total: 2, words: [{ text: "atp", n: 1 }] });
    expect(await results(itemId, true)).toEqual({
      total: 2,
      words: [
        { text: "rude word", n: 2, hidden: true },
        { text: "atp", n: 1, hidden: false },
      ],
    });
    // Someone sending the hidden word later does not bring it back.
    await answer(sessionId, itemId, { entries: ["rude word"] });
    expect(((await results(itemId)) as { words: unknown[] }).words).toEqual([
      { text: "atp", n: 1 },
    ]);
    // Hiding twice keeps one copy, so one "show" undoes it.
    await moderate(presenter.client, sessionId, itemId, true, { p_word: "rude word" });
    await moderate(presenter.client, sessionId, itemId, false, { p_word: "rude word" });
    expect(((await results(itemId)) as { words: unknown[] }).words).toHaveLength(2);
  });

  it("is closed to other presenters and to participants", async () => {
    const { sessionId, itemId } = await sessionWith("free_text", { prompt: "Unclear?" });
    await answer(sessionId, itemId, { text: "Keep me" });
    const { entries } = (await results(itemId)) as { entries: { id: string }[] };
    const target = { p_response_id: entries[0]!.id };

    const theirs = await moderate(other.client, sessionId, itemId, true, target);
    expect(theirs.error?.message).toContain("session_not_found");
    const anon = await moderate(publishableClient(), sessionId, itemId, true, target);
    expect(anon.error?.code).toBe("42501");
    expect(((await results(itemId)) as { entries: unknown[] }).entries).toHaveLength(1);

    // A presenter cannot reach into the responses table directly either.
    const direct = await presenter.client
      .from("responses")
      .update({ hidden: true })
      .eq("id", entries[0]!.id)
      .select("id");
    expect(direct.data ?? []).toEqual([]);

    // Nor name an entry from another item, or the wrong kind of target.
    const wrongKind = await moderate(presenter.client, sessionId, itemId, true, { p_word: "x" });
    expect(wrongKind.error?.message).toContain("invalid_action");
    const elsewhere = await sessionWith("free_text", { prompt: "Other" });
    const cross = await moderate(
      presenter.client,
      elsewhere.sessionId,
      elsewhere.itemId,
      true,
      target,
    );
    expect(cross.error?.message).toContain("item_not_found");
  });
});
