import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";
import { afterEach, describe, expect, it } from "vitest";
import type { SlideFileKind } from "@lectern/shared";
import { convertFile, officeProfileDir, officeToPdf, type ConvertedPage } from "./convert";
import { MESSAGES, UserError } from "./errors";
import { fixturePath } from "./fixtures";
import { processJob, type Job, type JobStore, type PageRecord } from "./job";

// Real conversions: these need soffice, pdfinfo, pdftoppm and pdftotext.

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function convert(
  name: string,
  kind: SlideFileKind,
  extra: { maxPages?: number; officeTimeoutMs?: number } = {},
) {
  const workDir = await mkdtemp(join(tmpdir(), "convert-test-"));
  dirs.push(workDir);
  const inputPath = join(workDir, `original.${kind}`);
  await copyFile(fixturePath(name), inputPath);
  const pages: ConvertedPage[] = [];
  const logs: string[] = [];
  const count = await convertFile({
    inputPath,
    kind,
    workDir,
    profileId: "test",
    log: (message) => logs.push(message),
    onPage: async (page) => void pages.push(page),
    ...extra,
  });
  return { count, pages, logs };
}

const failure = async (name: string, kind: SlideFileKind, extra = {}) => {
  try {
    await convert(name, kind, extra);
  } catch (error) {
    return error;
  }
  throw new Error(`${name} converted, but should have failed`);
};

describe("convertFile", () => {
  it("turns a 10 page PDF into 10 slides with images, thumbnails and text", async () => {
    const { count, pages } = await convert("ten-pages.pdf", "pdf");
    expect(count).toBe(10);
    expect(pages).toHaveLength(10);
    for (const [index, page] of pages.entries()) {
      expect(page.width).toBe(1920);
      expect(page.height).toBe(1080);
      expect(page.extractedText).toBe(`Page ${index + 1} Text on page ${index + 1}`);
      expect(page.speakerNotes).toBeNull();

      const image = await sharp(page.image).metadata();
      expect([image.format, image.width, image.height]).toEqual(["webp", 1920, 1080]);
      const thumb = await sharp(page.thumb).metadata();
      expect([thumb.format, thumb.width]).toEqual(["webp", 320]);
    }
    // Each page is its own picture, in order.
    expect(new Set(pages.map((page) => page.image.toString("base64"))).size).toBe(10);
  });

  it("attaches PowerPoint speaker notes to the right slides", async () => {
    const { pages, logs } = await convert("with-notes.pptx", "pptx");
    expect(pages.map((page) => page.extractedText)).toEqual([
      "Cell structure Alpha content",
      "Membranes Bravo content",
      "Respiration Charlie content",
      "Summary Delta content",
    ]);
    expect(pages.map((page) => page.speakerNotes)).toEqual([
      "Notes for alpha.\nSecond line.",
      null,
      "Notes for charlie.",
      "Notes for delta.",
    ]);
    expect(logs).toEqual([]);
  });

  it("leaves out a hidden slide and keeps the notes on the right slides", async () => {
    const { pages } = await convert("hidden-slide.pptx", "pptx");
    expect(pages.map((page) => [page.extractedText, page.speakerNotes])).toEqual([
      ["Visible one Alpha content", "Notes for alpha."],
      ["Visible three Charlie content", "Notes for charlie."],
      ["Visible four Delta content", "Notes for delta."],
    ]);
  });

  it("fails damaged files with a message the presenter can act on", async () => {
    for (const [name, kind] of [
      ["corrupt.pptx", "pptx"],
      ["corrupt.pdf", "pdf"],
    ] as const) {
      const error = await failure(name, kind);
      expect(error, name).toBeInstanceOf(UserError);
      expect((error as Error).message, name).toBe(MESSAGES.unreadable);
    }
  });

  it("fails a file whose contents do not match its name, before converting it", async () => {
    const png = await failure("wrong-extension.pdf", "pdf");
    expect(png).toBeInstanceOf(UserError);
    expect((png as Error).message).toBe(MESSAGES.mismatch("PDF"));

    const pdf = await failure("wrong-extension.pptx", "pptx");
    expect(pdf).toBeInstanceOf(UserError);
    expect((pdf as Error).message).toBe(MESSAGES.mismatch("PowerPoint"));
  });

  it("fails a file with too many pages", async () => {
    const error = await failure("ten-pages.pdf", "pdf", { maxPages: 9 });
    expect(error).toBeInstanceOf(UserError);
    expect((error as Error).message).toBe(MESSAGES.tooManyPages(10, 9));
  });

  it("stops LibreOffice at the time limit and leaves no process behind", async () => {
    const error = await failure("fifty-slides.pptx", "pptx", { officeTimeoutMs: 300 });
    expect(error).toBeInstanceOf(UserError);
    expect((error as Error).message).toBe(MESSAGES.tooSlow);

    await new Promise((resolve) => setTimeout(resolve, 500));
    const left = execFileSync("sh", ["-c", "ps -eo args | grep -c 'lo-tes[t]' || true"], {
      encoding: "utf8",
    });
    expect(left.trim()).toBe("0");
  });

  it("converts a 50 slide PowerPoint file well inside the time allowed", async () => {
    const started = Date.now();
    const { pages } = await convert("fifty-slides.pptx", "pptx");
    const seconds = (Date.now() - started) / 1000;
    expect(pages).toHaveLength(50);
    expect(pages[49]?.speakerNotes).toBe("Notes 50");
    console.log(`50 slides converted in ${seconds.toFixed(1)} s`);
    expect(seconds).toBeLessThan(90);
  });
});

// The whole job, with storage and the database replaced by memory.
function memoryStore(file: string, overrides: Partial<JobStore> = {}) {
  const state = {
    slides: new Map<string, Buffer>(),
    completed: null as PageRecord[] | null,
    failed: null as { message: string; retry: boolean } | null,
    touches: 0,
  };
  const store: JobStore = {
    download: async () => (await import("node:fs/promises")).readFile(fixturePath(file)),
    uploadSlide: async (path, data) => void state.slides.set(path, data),
    removeSlides: async (paths) => paths.forEach((path) => state.slides.delete(path)),
    itemCount: async () => 0,
    touch: async () => {
      state.touches += 1;
      return true;
    },
    complete: async (_job, pages) => void (state.completed = pages),
    fail: async (_job, message, retry) => {
      state.failed = { message, retry };
      return retry ? "queued" : "failed";
    },
    ...overrides,
  };
  return { store, state };
}

const job = (name: string): Job =>
  ({
    id: "11111111-1111-4111-8111-111111111111",
    deck_id: "22222222-2222-4222-8222-222222222222",
    workspace_id: "33333333-3333-4333-8333-333333333333",
    original_path: "ws/deck/upload/file",
    original_name: name,
    attempts: 1,
    insert_at_position: 0,
  }) as Job;

describe("processJob", () => {
  const run = async (file: string, name = file, overrides: Partial<JobStore> = {}) => {
    const tmpRoot = await mkdtemp(join(tmpdir(), "job-test-"));
    dirs.push(tmpRoot);
    const memory = memoryStore(file, overrides);
    const logs: string[] = [];
    const outcome = await processJob(job(name), memory.store, {
      tmpRoot,
      log: (message) => logs.push(message),
    });
    return { outcome, logs, left: await readdir(tmpRoot), ...memory.state };
  };

  it("uploads every page under the job's own folder and completes the job", async () => {
    const result = await run("with-notes.pptx", "Week 3 (final).pptx");
    expect(result.outcome).toBe("done");
    const base =
      "33333333-3333-4333-8333-333333333333/22222222-2222-4222-8222-222222222222/11111111-1111-4111-8111-111111111111";
    expect(result.completed?.map((page) => page.image_path)).toEqual(
      [1, 2, 3, 4].map((n) => `${base}/${n}.webp`),
    );
    expect(result.completed?.[0]).toMatchObject({
      thumb_path: `${base}/1.thumb.webp`,
      width: 1920,
      height: 1080,
      extracted_text: "Cell structure Alpha content",
      speaker_notes: "Notes for alpha.\nSecond line.",
    });
    expect([...result.slides.keys()].sort()).toEqual(
      [1, 2, 3, 4].flatMap((n) => [`${base}/${n}.thumb.webp`, `${base}/${n}.webp`]).sort(),
    );
    expect(result.failed).toBeNull();
    // The temporary directory is always removed.
    expect(result.left).toEqual([]);
  });

  it("fails for good, with the safe message, when the file is the problem", async () => {
    for (const [file, message] of [
      ["corrupt.pptx", MESSAGES.unreadable],
      ["corrupt.pdf", MESSAGES.unreadable],
      ["wrong-extension.pdf", MESSAGES.mismatch("PDF")],
      ["wrong-extension.pptx", MESSAGES.mismatch("PowerPoint")],
    ] as const) {
      const result = await run(file);
      expect(result.outcome, file).toBe("failed");
      expect(result.failed, file).toEqual({ message, retry: false });
      expect(result.completed, file).toBeNull();
      expect(result.slides.size, file).toBe(0);
      expect(result.left, file).toEqual([]);
    }
  });

  it("rejects a file type we do not convert", async () => {
    const result = await run("ten-pages.pdf", "talk.key");
    expect(result.failed).toEqual({ message: MESSAGES.unsupported, retry: false });
  });

  it("retries a fault on our side and never shows its detail", async () => {
    const result = await run("ten-pages.pdf", "ten-pages.pdf", {
      download: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.7:5432 secret-host");
      },
    });
    expect(result.outcome).toBe("queued");
    expect(result.failed).toEqual({ message: MESSAGES.fault, retry: true });
    expect(result.logs.join("\n")).toContain("ECONNREFUSED");
    expect(result.left).toEqual([]);
  });

  it("removes uploaded pages when the deck has no room", async () => {
    const early = await run("ten-pages.pdf", "ten-pages.pdf", { itemCount: async () => 295 });
    expect(early.failed).toEqual({ message: MESSAGES.deckFull(300), retry: false });
    expect(early.slides.size).toBe(0);

    // The deck filled up while the file was converting.
    const late = await run("ten-pages.pdf", "ten-pages.pdf", {
      complete: async () => {
        throw new Error("complete_conversion_job failed: deck_full");
      },
    });
    expect(late.failed).toEqual({ message: MESSAGES.deckFull(300), retry: false });
    expect(late.slides.size).toBe(0);
  });

  it("stops without reporting when another worker has taken the job", async () => {
    const result = await run("ten-pages.pdf", "ten-pages.pdf", { touch: async () => false });
    expect(result.outcome).toBe("lost");
    expect(result.failed).toBeNull();
    expect(result.completed).toBeNull();
    expect(result.left).toEqual([]);
  });
});

describe("LibreOffice profile", () => {
  it("runs with macros disabled, in a profile of its own", async () => {
    const workDir = await mkdtemp(join(tmpdir(), "convert-test-"));
    dirs.push(workDir);
    const inputPath = join(workDir, "original.pptx");
    await copyFile(fixturePath("with-notes.pptx"), inputPath);
    await officeToPdf(inputPath, workDir, "macro-check");

    // LibreOffice rewrites its settings file when it exits. The settings we
    // wrote before it started must still be in force afterwards.
    const settings = await readFile(
      join(officeProfileDir(workDir, "macro-check"), "user", "registrymodifications.xcu"),
      "utf8",
    );
    expect(settings).toMatch(/oor:name="DisableMacrosExecution"[^>]*>\s*<value>true<\/value>/);
    expect(settings).toMatch(/oor:name="MacroSecurityLevel"[^>]*>\s*<value>3<\/value>/);
    // It really was used as the profile: LibreOffice filled the rest of it in.
    expect((await readdir(officeProfileDir(workDir, "macro-check"))).length).toBeGreaterThan(0);
    expect(settings.length).toBeGreaterThan(600);
  });
});
