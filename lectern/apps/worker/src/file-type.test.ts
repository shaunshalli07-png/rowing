import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { slideFileKind, isKeynoteFile } from "@lectern/shared";
import { contentsMatch, detectFileKind } from "./file-type";
import { fixture } from "./fixtures";

const text = (value: string) => new TextEncoder().encode(value);

describe("detectFileKind", () => {
  it("recognises each accepted format by its contents", () => {
    expect(detectFileKind(fixture("ten-pages.pdf"))).toBe("pdf");
    expect(detectFileKind(fixture("with-notes.pptx"))).toBe("pptx");

    const odp = zipSync({
      mimetype: [text("application/vnd.oasis.opendocument.presentation"), { level: 0 }],
      "content.xml": text("<x/>"),
    });
    expect(detectFileKind(odp)).toBe("odp");

    const ole = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.alloc(64),
      Buffer.from("PowerPoint Document", "utf16le"),
    ]);
    expect(detectFileKind(ole)).toBe("ppt");
  });

  it("does not accept look-alikes", () => {
    // Another Office format in the same container as .ppt.
    const word = Buffer.concat([
      Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
      Buffer.from("WordDocument", "utf16le"),
    ]);
    expect(detectFileKind(word)).toBeNull();
    // A zip that is not a presentation, such as a .docx or an archive.
    expect(detectFileKind(zipSync({ "word/document.xml": text("<x/>") }))).toBe("zip");
    expect(detectFileKind(fixture("wrong-extension.pdf"))).toBeNull();
    expect(detectFileKind(text("<html>%PDF-</html>"))).toBeNull();
    expect(detectFileKind(new Uint8Array())).toBeNull();
  });

  it("treats a cut-off PowerPoint file as a zip for the converter to judge", () => {
    expect(detectFileKind(fixture("corrupt.pptx"))).toBe("zip");
  });
});

describe("contentsMatch", () => {
  it("needs the contents to be what the name says", () => {
    expect(contentsMatch("pdf", "pdf")).toBe(true);
    expect(contentsMatch("pptx", "pptx")).toBe(true);
    expect(contentsMatch("pdf", "pptx")).toBe(false);
    expect(contentsMatch("pptx", "pdf")).toBe(false);
    expect(contentsMatch("pptx", "odp")).toBe(false);
    expect(contentsMatch("ppt", "pptx")).toBe(false);
    expect(contentsMatch("pdf", null)).toBe(false);
    expect(contentsMatch("pdf", "zip")).toBe(false);
    expect(contentsMatch("ppt", "zip")).toBe(false);
  });

  it("lets an unreadable zip through only for zip based formats", () => {
    expect(contentsMatch("pptx", "zip")).toBe(true);
    expect(contentsMatch("odp", "zip")).toBe(true);
  });
});

describe("slideFileKind", () => {
  it("reads the kind from the file name", () => {
    expect(slideFileKind("Lecture 4.PDF")).toBe("pdf");
    expect(slideFileKind("deck.final.pptx")).toBe("pptx");
    expect(slideFileKind("old.ppt")).toBe("ppt");
    expect(slideFileKind("open.odp ")).toBe("odp");
  });

  it("rejects everything else", () => {
    for (const name of ["talk.key", "notes.docx", "image.png", "pptx", "archive.pdf.zip", ""]) {
      expect(slideFileKind(name), name).toBeNull();
    }
    expect(isKeynoteFile("Talk.KEY")).toBe(true);
    expect(isKeynoteFile("talk.pdf")).toBe(false);
  });
});
