import { describe, expect, it } from "vitest";
import {
  assembleParticipantState,
  type RawParticipantState,
} from "@/lib/session/participant-state";
import type { ItemStatus, SessionStatus } from "@/lib/session/types";

const answerKey = { correct_option_ids: ["a"], explanation: "Because." };
const results = { total: 3, counts: { a: 2, b: 1 } };

function raw(options: {
  sessionStatus?: SessionStatus;
  itemStatus?: ItemStatus;
  type?: "mcq" | "slide";
  next?: RawParticipantState["next"];
}): RawParticipantState {
  const { sessionStatus = "live", itemStatus = "open", type = "mcq", next = null } = options;
  return {
    participant_exists: true,
    session: {
      id: "s1",
      title: "Cell biology",
      status: sessionStatus,
      mode: "presenter_paced",
      identity_mode: "anonymous",
      settings: { auto_open: true, allow_scroll_back: true },
      current_position: 2,
      state_version: 42,
    },
    total: 5,
    item: {
      id: "i1",
      type,
      status: type === "slide" ? "showing" : itemStatus,
      content:
        type === "slide"
          ? {}
          : {
              prompt: "Which?",
              options: [
                { id: "a", text: "A" },
                { id: "b", text: "B" },
              ],
            },
      // The raw row always carries the key and may carry results.
      answer_key: type === "slide" ? null : answerKey,
      settings: { allow_change: true },
      image_url: type === "slide" ? "https://signed.example/slide.webp" : null,
      image_url_expires_at: null,
      extracted_text: type === "slide" ? "  A diagram of a cell  " : null,
      my_response: { option_ids: ["b"] },
      flagged_lost: false,
      results: type === "slide" ? null : results,
    },
    next,
  };
}

describe("assembleParticipantState", () => {
  it.each(["pending", "open", "closed"] as const)(
    "never includes the answer key or results while a question is %s",
    (itemStatus) => {
      const state = assembleParticipantState(raw({ itemStatus }));
      expect(state.item?.status).toBe(itemStatus);
      expect(state.item?.answer_key).toBeNull();
      expect(state.item?.results).toBeNull();

      const wire = JSON.stringify(state);
      expect(wire).not.toContain("correct_option_ids");
      expect(wire).not.toContain("Because.");
      expect(wire).not.toContain('"counts"');
    },
  );

  it("includes the answer key and results once the question is revealed", () => {
    const state = assembleParticipantState(raw({ itemStatus: "revealed" }));
    expect(state.item?.answer_key).toEqual(answerKey);
    expect(state.item?.results).toEqual(results);
  });

  it("keeps the participant's own answer at every status", () => {
    for (const itemStatus of ["open", "closed", "revealed"] as const) {
      const state = assembleParticipantState(raw({ itemStatus }));
      expect(state.item?.my_response).toEqual({ option_ids: ["b"] });
    }
  });

  it.each(["lobby", "ended"] as const)("sends no item at all in the %s", (sessionStatus) => {
    const state = assembleParticipantState(raw({ sessionStatus, itemStatus: "revealed" }));
    expect(state.item).toBeNull();
    expect(state.preload).toEqual([]);
    expect(JSON.stringify(state)).not.toContain("correct_option_ids");
  });

  it("matches the documented shape for a slide", () => {
    const state = assembleParticipantState(raw({ type: "slide" }));
    expect(state).toEqual({
      v: 42,
      session: {
        id: "s1",
        title: "Cell biology",
        status: "live",
        mode: "presenter_paced",
        identity_mode: "anonymous",
        allow_scroll_back: true,
      },
      position: 2,
      total: 5,
      item: {
        id: "i1",
        type: "slide",
        status: "showing",
        content: {},
        image_url: "https://signed.example/slide.webp",
        alt_text: "A diagram of a cell",
        my_response: { option_ids: ["b"] },
        answer_key: null,
        results: null,
        flagged_lost: false,
        allow_change: true,
        max_entries: null,
      },
      preload: [],
    });
  });

  it("preloads the next item only when it is a slide with a URL", () => {
    const slide = { type: "slide" as const, image_url: "https://signed.example/next.webp" };
    expect(assembleParticipantState(raw({ next: slide })).preload).toEqual([slide.image_url]);
    expect(
      assembleParticipantState(raw({ next: { type: "mcq", image_url: null } })).preload,
    ).toEqual([]);
    expect(
      assembleParticipantState(raw({ next: { type: "slide", image_url: null } })).preload,
    ).toEqual([]);
  });

  it("never exposes speaker notes, settings or internal fields", () => {
    const withExtras = raw({ itemStatus: "revealed" });
    (withExtras.item as Record<string, unknown>).speaker_notes = "Private notes";
    const wire = JSON.stringify(assembleParticipantState(withExtras));
    expect(wire).not.toContain("Private notes");
    expect(wire).not.toContain("image_url_expires_at");
    expect(wire).not.toContain("participant_exists");
  });

  it("sends no current item in a student-paced session", () => {
    const paced = raw({});
    paced.session.mode = "student_paced";
    const state = assembleParticipantState(paced);
    expect(state.item).toBeNull();
    expect(state.preload).toEqual([]);
    expect(JSON.stringify(state)).not.toContain("correct_option_ids");
  });
});
