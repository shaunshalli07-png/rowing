import { expect, test, type APIRequestContext, type BrowserContext } from "@playwright/test";
import {
  MCQ,
  buildDeck,
  createSession,
  presenterAction,
  signInAsNewPresenter,
  slideImage as slide,
} from "./helpers";

type ParticipantState = {
  v: number;
  position: number;
  session: { status: string };
  item: null | {
    id: string;
    type: string;
    status: string;
    answer_key: unknown;
    results: unknown;
    my_response: unknown;
    image_url: string | null;
  };
};

async function join(context: BrowserContext, code: string) {
  const response = await context.request.post("/api/join", { data: { code } });
  expect(response.status()).toBe(201);
  return ((await response.json()) as { session_id: string }).session_id;
}

async function stateOf(request: APIRequestContext, sessionId: string) {
  const response = await request.get(`/api/s/${sessionId}/state`);
  expect(response.status()).toBe(200);
  return { state: (await response.json()) as ParticipantState, text: await response.text() };
}

const answer = (request: APIRequestContext, sessionId: string, itemId: string, payload: unknown) =>
  request.post(`/api/s/${sessionId}/responses`, { data: { session_item_id: itemId, payload } });

test.describe("live session API", () => {
  // API only: one viewport is enough.
  test.skip(({ viewport }) => (viewport?.width ?? 0) < 500, "API tests run once");

  test("participant state for an open question never contains the answer key or results", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slide));
    const phone = await browser.newContext();
    const sessionId = await join(phone, session.join_code);
    expect(sessionId).toBe(session.id);

    // Lobby: no item at all.
    expect((await stateOf(phone.request, sessionId)).state.item).toBeNull();

    await presenterAction(page, session.id, "start");
    await presenterAction(page, session.id, "next");
    await presenterAction(page, session.id, "next");

    // Open.
    const open = await stateOf(phone.request, sessionId);
    expect(open.state.item).toMatchObject({ type: "mcq", status: "open" });
    expect(open.state.item?.answer_key).toBeNull();
    expect(open.state.item?.results).toBeNull();
    expect(open.text).not.toContain("correct_option_ids");
    expect(open.text).not.toContain(MCQ.explanation);
    expect(open.text).not.toContain("speaker_notes");

    const itemId = open.state.item!.id;
    expect((await answer(phone.request, sessionId, itemId, { option_ids: ["b"] })).status()).toBe(
      200,
    );

    // Still nothing after answering, nor after the question closes.
    const answered = await stateOf(phone.request, sessionId);
    expect(answered.state.item?.my_response).toEqual({ option_ids: ["b"] });
    expect(answered.text).not.toContain("correct_option_ids");
    expect(answered.state.item?.results).toBeNull();

    await presenterAction(page, session.id, "close");
    const closed = await stateOf(phone.request, sessionId);
    expect(closed.state.item?.status).toBe("closed");
    expect(closed.text).not.toContain("correct_option_ids");
    expect(closed.state.item?.results).toBeNull();

    // Revealed: now, and only now, the key and results are sent.
    await presenterAction(page, session.id, "reveal");
    const revealed = await stateOf(phone.request, sessionId);
    expect(revealed.state.item?.answer_key).toEqual({
      correct_option_ids: ["a"],
      explanation: MCQ.explanation,
    });
    expect(revealed.state.item?.results).toEqual({ total: 1, counts: { b: 1 } });

    // State and version are closed or harmless without a cookie.
    expect((await request.get(`/api/s/${sessionId}/state`)).status()).toBe(401);
    const version = await request.get(`/api/s/${sessionId}/version`);
    expect(await version.json()).toEqual({ v: revealed.state.v });
    expect(version.headers()["cache-control"]).toContain("s-maxage=1");
    expect((await request.get(`/api/sessions/${sessionId}/presenter-state`)).status()).toBe(401);
    await phone.close();
  });

  test("a response to a closed item, a non-current item or an unknown option is rejected", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slide));
    const phone = await browser.newContext();
    const sessionId = await join(phone, session.join_code);
    const send = (itemId: string, payload: unknown) =>
      answer(phone.request, sessionId, itemId, payload);
    const code = async (response: Awaited<ReturnType<typeof send>>) =>
      ((await response.json()) as { error: { code: string } }).error.code;

    // The question's id, read by the presenter before it is on screen.
    await presenterAction(page, session.id, "start");
    const slideItem = (await stateOf(phone.request, sessionId)).state.item!;
    await presenterAction(page, session.id, "next");
    await presenterAction(page, session.id, "next");
    const question = (await stateOf(phone.request, sessionId)).state.item!;
    const valid = { option_ids: ["a"] };

    // Unknown option id, and other malformed payloads.
    const unknown = await send(question.id, { option_ids: ["zzz"] });
    expect(unknown.status()).toBe(422);
    expect(await code(unknown)).toBe("invalid_payload");
    expect((await send(question.id, { option_ids: ["a", "b"] })).status()).toBe(422);
    expect((await send(question.id, { option_ids: [] })).status()).toBe(422);
    expect((await send(question.id, "a")).status()).toBe(422);

    // A slide, and an item id from nowhere.
    expect(await code(await send(slideItem.id, valid))).toBe("not_a_question");
    const nowhere = await send("11111111-1111-4111-8111-111111111111", valid);
    expect(nowhere.status()).toBe(404);

    // Closed.
    await presenterAction(page, session.id, "close");
    const closed = await send(question.id, valid);
    expect(closed.status()).toBe(409);
    expect(await code(closed)).toBe("item_not_open");

    // Reopened, then the presenter moves on: the open question is not current.
    await presenterAction(page, session.id, "open");
    expect((await send(question.id, valid)).status()).toBe(200);
    await presenterAction(page, session.id, "next");
    const notCurrent = await send(question.id, { option_ids: ["b"] });
    expect(notCurrent.status()).toBe(409);
    expect(await code(notCurrent)).toBe("not_current_item");

    // No cookie, and a cookie from another session.
    expect((await answer(request, sessionId, question.id, valid)).status()).toBe(401);
    const otherSession = await createSession(page, await buildDeck(page, slide));
    const stranger = await browser.newContext();
    await join(stranger, otherSession.join_code);
    expect((await answer(stranger.request, sessionId, question.id, valid)).status()).toBe(401);

    // Ended.
    await presenterAction(page, session.id, "end");
    expect(await code(await send(question.id, valid))).toBe("session_not_live");

    // Only the one accepted answer was ever stored.
    const results = await page.request.get(
      `/api/sessions/${session.id}/results?item=${question.id}`,
    );
    expect(await results.json()).toMatchObject({
      response_count: 1,
      results: { total: 1, counts: { a: 1 } },
    });
    await phone.close();
    await stranger.close();
  });

  test("two identical presenter actions with the same version advance the deck once", async ({
    page,
    request,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slide));
    const started = await presenterAction(page, session.id, "start");
    expect(started.state.position).toBe(0);

    const v = started.state.v;
    const [first, second] = await Promise.all([
      presenterAction(page, session.id, "next", v),
      presenterAction(page, session.id, "next", v),
    ]);
    expect([first.stale, second.stale].sort()).toEqual([false, true]);
    // Both replies describe the same, single step forward.
    expect(first.state.position).toBe(1);
    expect(second.state.position).toBe(1);
    expect(first.state.v).toBe(v + 1);
    expect(second.state.v).toBe(v + 1);

    const again = await presenterAction(page, session.id, "next", v);
    expect(again).toMatchObject({ stale: true, state: { position: 1, v: v + 1 } });
  });

  test("joining resumes on the same device and rejects bad codes", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slide));
    const phone = await browser.newContext();

    const first = await phone.request.post("/api/join", { data: { code: session.join_code } });
    expect(first.status()).toBe(201);
    const cookie = (await phone.cookies()).find((entry) => entry.name === `p_${session.id}`);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: "Lax" });

    // Spaces in the code are fine, and the same device stays one participant.
    const spaced = `${session.join_code.slice(0, 3)} ${session.join_code.slice(3)}`;
    const second = await phone.request.post("/api/join", { data: { code: spaced } });
    expect(await second.json()).toMatchObject({ session_id: session.id, resumed: true });
    const results = await page.request.get(`/api/sessions/${session.id}/results`);
    expect(await results.json()).toMatchObject({ participant_count: 1 });

    for (const bad of ["000000", "12345", "abcdef", ""]) {
      const response = await phone.request.post("/api/join", { data: { code: bad } });
      expect(response.status(), bad).toBe(404);
    }

    // After the session ends its code no longer works.
    await presenterAction(page, session.id, "end");
    const late = await browser.newContext();
    const ended = await late.request.post("/api/join", { data: { code: session.join_code } });
    expect(ended.status()).toBe(404);
    await phone.close();
    await late.close();
  });

  test("another presenter cannot read, drive or see results of the session", async ({
    page,
    request,
    browser,
  }) => {
    await signInAsNewPresenter(page, request);
    const session = await createSession(page, await buildDeck(page, slide));

    const context = await browser.newContext();
    const other = await context.newPage();
    await signInAsNewPresenter(other, context.request);
    expect((await other.request.get(`/api/sessions/${session.id}/presenter-state`)).status()).toBe(
      404,
    );
    expect((await other.request.get(`/api/sessions/${session.id}/results`)).status()).toBe(404);
    const drive = await other.request.post(`/api/sessions/${session.id}/actions`, {
      data: { action: "start", expected_version: 0 },
    });
    expect(drive.status()).toBe(404);
    await other.goto(`/app/sessions/${session.id}/console`);
    await expect(other.getByRole("heading", { name: "Page not found" })).toBeVisible();
    await context.close();
  });
});
