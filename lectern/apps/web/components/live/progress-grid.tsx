"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/editor/client-api";
import type { ProgressCell, ProgressGrid as Grid } from "@/lib/session/types";
import { cn } from "@/lib/utils";

const POLL_MS = 2_000;

// Each state has a symbol and words as well as a colour, so the grid does
// not depend on colour alone.
const CELLS: Record<ProgressCell | "none", { symbol: string; text: string; className: string }> = {
  correct: { symbol: "✓", text: "Correct", className: "bg-success/15 text-success" },
  incorrect: { symbol: "✗", text: "Incorrect", className: "bg-destructive/10 text-destructive" },
  answered: { symbol: "●", text: "Answered", className: "bg-primary/10 text-primary" },
  none: { symbol: "", text: "Not answered", className: "" },
};

// The student-paced progress grid (build plan Phase 6): one row for each
// participant, one column for each question. Polls every 2 seconds while the
// session runs, then loads once more when it ends.
export function ProgressGrid({ sessionId, running }: { sessionId: string; running: boolean }) {
  const [grid, setGrid] = useState<Grid | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const next = await api<Grid>(`/api/sessions/${sessionId}/progress`);
        if (stopped) return;
        setGrid(next);
        setFailed(false);
      } catch {
        if (!stopped) setFailed(true);
      }
    };
    void load();
    const timer = running ? setInterval(() => void load(), POLL_MS) : null;
    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
    };
  }, [sessionId, running]);

  if (!grid) {
    return (
      <p className="text-muted-foreground">
        {failed ? "We could not load progress. Trying again." : "Loading progress"}
      </p>
    );
  }
  if (grid.questions.length === 0) {
    return <p className="text-muted-foreground">This deck has no questions.</p>;
  }
  if (grid.participants.length === 0) {
    return <p className="text-muted-foreground">Nobody has joined yet.</p>;
  }

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm" data-testid="progress-grid">
          <caption className="sr-only">Progress of each participant through each question</caption>
          <thead>
            <tr className="bg-muted">
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Participant
              </th>
              {grid.questions.map((question, index) => (
                <th
                  key={question.id}
                  scope="col"
                  className="px-2 py-2 text-center font-medium"
                  title={question.prompt ?? undefined}
                >
                  Q{index + 1}
                  <span className="sr-only">: {question.prompt}</span>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Finished
              </th>
            </tr>
          </thead>
          <tbody>
            {grid.participants.map((participant) => (
              <tr
                key={participant.id}
                className="border-t border-border"
                data-participant={participant.name ?? `Participant ${participant.number}`}
              >
                <th scope="row" className="max-w-48 truncate px-3 py-2 text-left font-medium">
                  {participant.name ?? `Participant ${participant.number}`}
                </th>
                {grid.questions.map((question) => {
                  const state = participant.cells[question.id] ?? "none";
                  const cell = CELLS[state];
                  return (
                    <td
                      key={question.id}
                      data-cell={state}
                      className={cn("px-2 py-2 text-center font-semibold", cell.className)}
                    >
                      <span aria-hidden>{cell.symbol}</span>
                      <span className="sr-only">{cell.text}</span>
                    </td>
                  );
                })}
                <td className="px-3 py-2" data-finished={participant.finished}>
                  {participant.finished ? "Yes" : "Not yet"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">
        ✓ correct, ✗ incorrect, ● answered (a question with no right answer). An empty cell means
        not answered yet.
      </p>
    </div>
  );
}
