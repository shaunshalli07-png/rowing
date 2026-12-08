import { readPrompt } from "@/lib/editor/drafts";
import { answerText } from "./answer-text";

// The byte order mark makes Excel read the file as UTF-8.
export const CSV_BOM = "﻿";

export type ExportRow = {
  position: number;
  type: string;
  content: unknown;
  participant: string;
  payload: unknown;
  is_correct: boolean | null;
  answered_at: string;
};

// Quotes a cell when it needs it. Text from participants is untrusted, and a
// spreadsheet would run a cell that starts with =, +, - or @ as a formula,
// so those get a leading apostrophe, which spreadsheets show as plain text.
export function csvCell(value: string | number): string {
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const HEADER = [
  "Item",
  "Type",
  "Question",
  "Participant",
  "Answer",
  "Correct",
  "Answered at (UTC)",
];

// One row for each response (build plan Phase 7). Lines end with CRLF, as
// the CSV convention and Excel expect.
export function responsesCsv(rows: ExportRow[]): string {
  const lines = [HEADER.map(csvCell).join(",")];
  for (const row of rows) {
    lines.push(
      [
        row.position + 1,
        row.type,
        readPrompt(row.content),
        row.participant,
        answerText(row.type, row.content, row.payload),
        row.is_correct === null ? "" : row.is_correct ? "Yes" : "No",
        row.answered_at.replace("T", " ").replace(/(\.\d+)?(\+00:00|Z)$/, ""),
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return CSV_BOM + lines.join("\r\n") + "\r\n";
}
