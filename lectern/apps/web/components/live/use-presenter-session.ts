"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, json } from "@/lib/editor/client-api";
import { useSessionSync } from "@/lib/realtime/use-session-sync";
import type { PresenterAction, PresenterState, ResultsPayload } from "@/lib/session/types";

const QUESTION_POLL_MS = 1_000;
const IDLE_POLL_MS = 2_000;

// Shared by the console and the projector: the synced state, the action
// dispatcher and the polled results (build plan section 8.4).
export function usePresenterSession(sessionId: string, initialState: PresenterState) {
  const { state: synced, accept } = useSessionSync<PresenterState>({
    sessionId,
    stateUrl: `/api/sessions/${sessionId}/presenter-state`,
    initialState,
    jitterMs: 0,
  });
  const state = synced ?? initialState;
  const [problem, setProblem] = useState<string | null>(null);
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // Every action carries the version it was based on. A repeat of the same
  // press (a double click or clicker bounce) arrives stale and does nothing.
  const act = useCallback(
    async (action: PresenterAction, position?: number) => {
      try {
        const reply = await api<{ stale: boolean; state: PresenterState }>(
          `/api/sessions/${sessionId}/actions`,
          json("POST", { action, expected_version: stateRef.current.v, position }),
        );
        setProblem(null);
        accept(reply.state);
      } catch (error) {
        // "Not possible right now" (for example Next on the last item) is not
        // worth interrupting the presenter for.
        if (error instanceof ApiError && error.code === "invalid_action") return;
        setProblem(error instanceof ApiError ? error.message : "That did not work. Try again.");
      }
    },
    [accept, sessionId],
  );

  // Results and the participant count, polled with an ETag.
  const item = state.item;
  const itemId = item && item.type !== "slide" ? item.id : null;
  const active = state.session.status !== "ended";
  const fast = item !== null && (item.status === "open" || item.status === "closed");
  const [polled, setPolled] = useState<{ key: string; data: ResultsPayload } | null>(null);
  const key = itemId ?? "none";

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let etag: string | null = null;
    let timer: ReturnType<typeof setTimeout>;
    const url = `/api/sessions/${sessionId}/results${itemId ? `?item=${itemId}` : ""}`;

    const poll = async () => {
      try {
        const response = await fetch(url, {
          headers: etag ? { "If-None-Match": etag } : undefined,
          cache: "no-store",
        });
        if (response.status === 200) {
          etag = response.headers.get("etag");
          const data = (await response.json()) as ResultsPayload;
          if (!cancelled) setPolled({ key, data });
        }
      } catch {
        // Try again on the next tick.
      }
      if (!cancelled) timer = setTimeout(poll, fast ? QUESTION_POLL_MS : IDLE_POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [active, fast, itemId, key, sessionId]);

  const current = polled?.key === key ? polled.data : null;
  return {
    state,
    act,
    problem,
    dismissProblem: () => setProblem(null),
    results: current?.results ?? null,
    responseCount: current?.response_count ?? item?.response_count ?? 0,
    participantCount: polled?.data.participant_count ?? state.participant_count,
  };
}
