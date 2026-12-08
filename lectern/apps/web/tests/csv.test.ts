import { describe, expect, it } from "vitest";
import { answerText } from "@/lib/session/answer-text";
import { CSV_BOM, csvCell, responsesCsv, type ExportRow } from "@/lib/session/csv";
import { percent } from "@/lib/session/report";

const options = [
  { id: "a", text: "Mitochondria" },
  { id: "b", text: "Nucleus, the" },
];

const row = (overrides: Partial<ExportRow>): ExportRow => ({
  position: 2,
  type: "mcq",
  content: { prompt: "Which organelle?", options },
  participant: "Participant 1",
  payload: { option_ids: ["a"] },
  is_correct: true,
  answered_at: "2026-12-08T10:15:30.123456+00:00",
  ...overrides,
});

describe("answerText", () => {
  it("gives chosen options by their text, in question order", () => {
    expect(answerText("multi", { options }, { option_ids: ["b", "a"] })).toBe(
      "Mitochondria; Nucleus, the",
    );
    expect(answerText("mcq", { options }, { option_ids: ["gone"] })).toBe("");
  });

  it("handles the other types and bad payloads", () => {
    expect(answerText("rating", {}, { value: 4 })).toBe("4");
    expect(answerText("word_cloud", {}, { entries: ["atp", "energy"] })).toBe("atp; energy");
    expect(answerText("free_text", {}, { text: "Because." })).toBe("Because.");
    expect(answerText("free_text", {}, null)).toBe("");
    expect(answerText("slide", {}, {})).toBe("");
  });
});

describe("csvCell", () => {
  it("quotes commas, quotes and line breaks", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
  });

  it("stops a spreadsheet running participant text as a formula", () => {
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-1")).toBe("'-1");
    expect(csvCell("@cmd")).toBe("'@cmd");
    // Numbers the server produced are left alone.
    expect(csvCell(-1)).toBe("-1");
  });
});

describe("responsesCsv", () => {
  it("starts with a byte order mark and a header, with CRLF line ends", () => {
    const csv = responsesCsv([]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv).toBe(
      `${CSV_BOM}Item,Type,Question,Participant,Answer,Correct,Answered at (UTC)\r\n`,
    );
  });

  it("writes one row for each response", () => {
    const csv = responsesCsv([
      row({}),
      row({
        position: 3,
        type: "free_text",
        content: { prompt: "Any questions?" },
        participant: "Zoë 学生",
        payload: { text: 'Why "ATP", and how?\nThanks' },
        is_correct: null,
      }),
      row({ participant: "Ben", payload: { option_ids: ["b"] }, is_correct: false }),
    ]);
    const lines = csv.slice(1).split("\r\n");
    expect(lines[1]).toBe(
      "3,mcq,Which organelle?,Participant 1,Mitochondria,Yes,2026-12-08 10:15:30",
    );
    expect(lines[2] + "\r\n" + lines[3]).toContain("4,free_text,Any questions?,Zoë 学生,");
    expect(csv).toContain('"Why ""ATP"", and how?\nThanks",,2026-12-08 10:15:30');
    expect(csv).toContain('3,mcq,Which organelle?,Ben,"Nucleus, the",No,');
  });
});

describe("percent", () => {
  it("rounds to a whole percentage and copes with nothing to divide by", () => {
    expect(percent(1, 3)).toBe(33);
    expect(percent(2, 3)).toBe(67);
    expect(percent(0, 0)).toBeNull();
  });
});
