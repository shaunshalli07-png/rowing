import { describe, expect, it } from "vitest";
import { assemblePacedState, type RawPacedState } from "@/lib/session/paced-state";
import type { SessionStatus } from "@/lib/session/types";

const answerKey = { correct_option_ids: ["a"], explanation: "Because." };

function raw(options: {
  status?: SessionStatus;
  instantFeedback?: boolean;
  answered?: boolean;
  finished?: boolean;
}): RawPacedState {
  const { status = "live", instantFeedback = false, answered = false, finished = false } = options;
  return {
    session: {
      id: "s1",
      title: "Quiz",
      status,
      mode: "student_paced",
      settings: { instant_feedback: instantFeedback },
      state_version: 7,
    },
    participant: { finished_at: finished ? "2026-12-08T10:00:00Z" : null, paced_position: 1 },
    items: [
      {
        id: "slide",
        position: 0,
        type: "slide",
        status: "showing",
        content: {},
        answer_key: null,
        settings: {},
        image_url: "https://example.test/slide.webp",
        image_url_expires_at: null,
        extracted_text: " Title ",
        my_response: null,
        is_correct: null,
      },
      {
        id: "q1",
        position: 1,
        type: "mcq",
        status: status === "ended" ? "closed" : "open",
        content: { prompt: "Which?", options: [{ id: "a", text: "A" }] },
        answer_key: answerKey,
        settings: {},
        image_url: null,
        image_url_expires_at: null,
        extracted_text: null,
        my_response: answered ? { option_ids: ["a"] } : null,
        is_correct: answered ? true : null,
      },
    ],
  };
}

const question = (state: ReturnType<typeof assemblePacedState>) => state.items[1]!;

describe("assemblePacedState", () => {
  it("never sends a key or a verdict while live with instant feedback off", () => {
    for (const answered of [false, true]) {
      for (const finished of [false, true]) {
        const state = assemblePacedState(raw({ answered, finished }));
        expect(question(state).answer_key).toBeNull();
        expect(question(state).is_correct).toBeNull();
        expect(JSON.stringify(state)).not.toContain("correct_option_ids");
        expect(JSON.stringify(state)).not.toContain("Because.");
      }
    }
  });

  it("with instant feedback, sends the key only for an answered question", () => {
    const before = assemblePacedState(raw({ instantFeedback: true }));
    expect(question(before).answer_key).toBeNull();
    expect(JSON.stringify(before)).not.toContain("correct_option_ids");

    const after = assemblePacedState(raw({ instantFeedback: true, answered: true }));
    expect(question(after).answer_key).toEqual(answerKey);
    expect(question(after).is_correct).toBe(true);
  });

  it("locks an answer once sent when instant feedback is on", () => {
    expect(question(assemblePacedState(raw({}))).allow_change).toBe(true);
    expect(question(assemblePacedState(raw({ instantFeedback: true }))).allow_change).toBe(false);
  });

  it("sends keys to everyone once the session has ended", () => {
    const state = assemblePacedState(raw({ status: "ended" }));
    expect(question(state).answer_key).toEqual(answerKey);
  });

  it("sends no items before the presenter starts", () => {
    expect(assemblePacedState(raw({ status: "lobby" })).items).toEqual([]);
  });

  it("reports finishing, the saved position and slide details", () => {
    const state = assemblePacedState(raw({ finished: true }));
    expect(state.finished).toBe(true);
    expect(state.position).toBe(1);
    expect(state.v).toBe(7);
    expect(state.items[0]).toMatchObject({
      image_url: "https://example.test/slide.webp",
      alt_text: "Title",
    });
  });
});
