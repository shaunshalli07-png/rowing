import { strToU8, unzipSync, zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { fixture } from "./fixtures";
import { notesForPages, readPptxSlides } from "./pptx-notes";

const MAX = 20_000;

// Rewrites parts of a fixture to build awkward but valid files.
function edit(name: string, change: (files: Record<string, Uint8Array>) => void): Uint8Array {
  const files = unzipSync(fixture(name));
  change(files);
  return zipSync(files);
}

const replaceIn = (files: Record<string, Uint8Array>, path: string, from: string, to: string) => {
  const before = Buffer.from(files[path]!).toString("utf8");
  if (!before.includes(from)) throw new Error(`${from} not found in ${path}`);
  files[path] = strToU8(before.replace(from, to));
};

describe("readPptxSlides", () => {
  it("reads notes in slide order, keeping paragraphs and leaving out slide numbers", () => {
    expect(readPptxSlides(fixture("with-notes.pptx"), MAX)).toEqual([
      { hidden: false, notes: "Notes for alpha.\nSecond line." },
      { hidden: false, notes: "" },
      { hidden: false, notes: "Notes for charlie." },
      { hidden: false, notes: "Notes for delta." },
    ]);
  });

  it("marks hidden slides", () => {
    const slides = readPptxSlides(fixture("hidden-slide.pptx"), MAX);
    expect(slides?.map((slide) => slide.hidden)).toEqual([false, true, false, false]);
    expect(slides?.[1]?.notes).toBe("Notes for the hidden slide.");
  });

  it("follows the presentation's slide order, not the file names", () => {
    // Swap the first two slide ids in presentation.xml: slide2 now comes first.
    const reordered = edit("with-notes.pptx", (files) => {
      const xml = Buffer.from(files["ppt/presentation.xml"]!).toString("utf8");
      const ids = [...xml.matchAll(/<p:sldId [^>]*\/>/g)].map((match) => match[0]);
      expect(ids.length).toBe(4);
      files["ppt/presentation.xml"] = strToU8(
        xml.replace(ids[0]!, "FIRST").replace(ids[1]!, ids[0]!).replace("FIRST", ids[1]!),
      );
    });
    expect(readPptxSlides(reordered, MAX)?.map((slide) => slide.notes)).toEqual([
      "",
      "Notes for alpha.\nSecond line.",
      "Notes for charlie.",
      "Notes for delta.",
    ]);
  });

  it("caps very long notes", () => {
    expect(readPptxSlides(fixture("with-notes.pptx"), 9)?.[0]?.notes).toBe("Notes for");
  });

  it("gives up rather than guess when the file is not as expected", () => {
    expect(readPptxSlides(fixture("corrupt.pptx"), MAX)).toBeNull();
    expect(readPptxSlides(fixture("ten-pages.pdf"), MAX)).toBeNull();
    expect(readPptxSlides(new Uint8Array(), MAX)).toBeNull();

    // A slide is missing from the package.
    const missingSlide = edit("with-notes.pptx", (files) => {
      delete files["ppt/slides/slide3.xml"];
    });
    expect(readPptxSlides(missingSlide, MAX)).toBeNull();

    // A slide points at a notes part that is not there.
    const missingNotes = edit("with-notes.pptx", (files) => {
      const name = Object.keys(files).find((path) => /notesSlides\/notesSlide\d+\.xml$/.test(path));
      delete files[name!];
    });
    expect(readPptxSlides(missingNotes, MAX)).toBeNull();
  });

  it("does not treat text in a notes page footer as notes", () => {
    const withFooter = edit("with-notes.pptx", (files) => {
      replaceIn(
        files,
        "ppt/notesSlides/notesSlide1.xml",
        '<p:ph type="sldNum" idx="5" sz="quarter"/></p:nvPr></p:nvSpPr><p:spPr/>',
        '<p:ph type="sldNum" idx="5" sz="quarter"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>17</a:t></a:r></a:p></p:txBody>',
      );
    });
    expect(readPptxSlides(withFooter, MAX)?.[0]?.notes).toBe("Notes for alpha.\nSecond line.");
  });
});

describe("notesForPages", () => {
  const slides = [
    { hidden: false, notes: "one" },
    { hidden: true, notes: "hidden" },
    { hidden: false, notes: "" },
    { hidden: false, notes: "four" },
  ];

  it("maps notes to pages, skipping hidden slides", () => {
    expect(notesForPages(slides, 3)).toEqual({ notes: ["one", null, "four"] });
  });

  it("attaches nothing when the counts do not agree", () => {
    for (const pages of [2, 4]) {
      const result = notesForPages(slides, pages);
      expect(result.notes).toBeNull();
      expect(result.reason).toContain("3 visible slides");
    }
    expect(notesForPages(null, 3).notes).toBeNull();
  });
});
