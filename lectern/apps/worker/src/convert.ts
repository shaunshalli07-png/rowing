import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";
import {
  LIMITS,
  MAX_PAGES_PER_UPLOAD,
  SLIDE_WEBP_QUALITY,
  SLIDE_WIDTH_PX,
  THUMB_WIDTH_PX,
  type SlideFileKind,
} from "@lectern/shared";
import { MESSAGES, UserError } from "./errors";
import { CommandError, run } from "./exec";
import { KIND_LABELS, contentsMatch, detectFileKind } from "./file-type";
import { notesForPages, readPptxSlides } from "./pptx-notes";
import { collapseWhitespace } from "./text";

// One conversion at a time, and little memory: this runs in a 1 GB container.
sharp.concurrency(1);
sharp.cache(false);

export const OFFICE_TIMEOUT_MS = 180_000;
const PDF_TOOL_TIMEOUT_MS = 30_000;
// Rasterising is the slow part of a large PDF.
const RASTER_TIMEOUT_MS = 240_000;

export type ConvertedPage = {
  image: Buffer;
  thumb: Buffer;
  width: number;
  height: number;
  extractedText: string | null;
  speakerNotes: string | null;
};

export type ConvertOptions = {
  // The original file, already on disk inside workDir.
  inputPath: string;
  kind: SlideFileKind;
  // A directory used by this job alone. The caller deletes it afterwards.
  workDir: string;
  // Unique per job: two LibreOffice runs must never share a profile.
  profileId: string;
  maxPages?: number;
  officeTimeoutMs?: number;
  log?: (message: string) => void;
  // Called with each finished page, in order, so pages need not all be held
  // in memory at once.
  onPage: (page: ConvertedPage, index: number, total: number) => Promise<void>;
};

// Steps 3 to 8 of build plan section 12.3. Returns the page count.
export async function convertFile(options: ConvertOptions): Promise<number> {
  const { inputPath, kind, workDir, log = () => undefined } = options;
  const maxPages = options.maxPages ?? MAX_PAGES_PER_UPLOAD;
  const original = await readFile(inputPath);

  // Step 3: the contents must be what the name says.
  if (!contentsMatch(kind, detectFileKind(original))) {
    throw new UserError(MESSAGES.mismatch(KIND_LABELS[kind]));
  }

  // Step 4: anything that is not a PDF goes through LibreOffice.
  const pdfPath =
    kind === "pdf"
      ? inputPath
      : await officeToPdf(inputPath, workDir, options.profileId, options.officeTimeoutMs);

  // Step 5.
  const pageCount = await countPages(pdfPath);
  const shapes =
    pageCount >= 1 && pageCount <= maxPages ? await pageShapes(pdfPath, pageCount) : [];
  if (pageCount < 1) throw new UserError(MESSAGES.empty);
  if (pageCount > maxPages) throw new UserError(MESSAGES.tooManyPages(pageCount, maxPages));

  // Step 8, done before the slow part so a mismatch is logged early.
  let notes: (string | null)[] | null = null;
  if (kind === "pptx") {
    const matched = notesForPages(readPptxSlides(original, LIMITS.speakerNotesMax), pageCount);
    notes = matched.notes;
    if (matched.reason) log(`Speaker notes skipped: ${matched.reason}.`);
  }

  // Step 6: one PNG per page, 1920 px wide.
  const rasterDir = join(workDir, "pages");
  await mkdir(rasterDir, { recursive: true });
  await pdfTool(
    "pdftoppm",
    [
      "-png",
      "-scale-to-x",
      String(SLIDE_WIDTH_PX),
      "-scale-to-y",
      "-1",
      pdfPath,
      join(rasterDir, "p"),
    ],
    RASTER_TIMEOUT_MS,
  );
  const pngs = (await readdir(rasterDir))
    .map((name) => ({ name, page: Number(/^p-(\d+)\.png$/.exec(name)?.[1]) }))
    .filter((entry) => Number.isInteger(entry.page))
    .sort((a, b) => a.page - b.page);
  if (pngs.length !== pageCount) {
    throw new Error(`Expected ${pageCount} page images, found ${pngs.length}.`);
  }

  for (const [index, png] of pngs.entries()) {
    const source = join(rasterDir, png.name);
    // Poppler rounds the height up, so a 16:9 slide comes out 1081 px tall.
    // Trim the stray row or two so the image has the page's own shape.
    const raster = await sharp(source).metadata();
    const ratio = shapes[index];
    const wanted = ratio ? Math.round(raster.width * ratio) : raster.height;
    const height =
      raster.height - wanted > 0 && raster.height - wanted <= 2 ? wanted : raster.height;
    const trimmed = await sharp(source)
      .extract({ left: 0, top: 0, width: raster.width, height })
      .png({ compressionLevel: 1 })
      .toBuffer();

    const { data: image, info } = await sharp(trimmed)
      .webp({ quality: SLIDE_WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true });
    const thumb = await sharp(trimmed)
      .resize({ width: THUMB_WIDTH_PX })
      .webp({ quality: SLIDE_WEBP_QUALITY })
      .toBuffer();

    // Step 7.
    const text = await pdfTool(
      "pdftotext",
      ["-f", String(png.page), "-l", String(png.page), "-layout", pdfPath, "-"],
      PDF_TOOL_TIMEOUT_MS,
    );
    await options.onPage(
      {
        image,
        thumb,
        width: info.width,
        height: info.height,
        extractedText: collapseWhitespace(text, LIMITS.extractedTextMax) || null,
        speakerNotes: notes?.[index] ?? null,
      },
      index,
      pageCount,
    );
  }
  return pageCount;
}

// Settings written into each job's LibreOffice profile before it starts
// (security rule 7.9): macros are disabled outright, and the security level
// is set to its highest as a second line. An uploaded file is untrusted, so
// nothing inside it may run.
export const OFFICE_PROFILE_SETTINGS = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
</oor:items>
`;

// Where a job's LibreOffice profile lives. One for each job, never shared
// (build plan section 19, item 7).
export const officeProfileDir = (workDir: string, profileId: string): string =>
  join(workDir, `lo-${profileId}`);

export async function officeToPdf(
  inputPath: string,
  workDir: string,
  profileId: string,
  timeoutMs = OFFICE_TIMEOUT_MS,
): Promise<string> {
  const outDir = join(workDir, "pdf");
  await mkdir(outDir, { recursive: true });
  const profileDir = officeProfileDir(workDir, profileId);
  await mkdir(join(profileDir, "user"), { recursive: true });
  await writeFile(join(profileDir, "user", "registrymodifications.xcu"), OFFICE_PROFILE_SETTINGS);
  try {
    await run(
      "soffice",
      [
        "--headless",
        "--norestore",
        `-env:UserInstallation=file://${profileDir}`,
        "--convert-to",
        "pdf",
        "--outdir",
        outDir,
        inputPath,
      ],
      // HOME inside the job directory, so nothing is shared between jobs.
      { timeoutMs, cwd: workDir, env: { ...process.env, HOME: workDir } },
    );
  } catch (error) {
    if (error instanceof CommandError && error.timedOut) throw new UserError(MESSAGES.tooSlow);
    // Failed to start, or crashed: our fault until shown otherwise.
    throw error;
  }

  // LibreOffice exits with 0 even when it could not load the file. The only
  // reliable signal is whether the PDF exists.
  const produced = (await readdir(outDir)).find((name) => name.toLowerCase().endsWith(".pdf"));
  if (!produced) throw new UserError(MESSAGES.unreadable);
  const pdfPath = join(outDir, produced);
  if ((await stat(pdfPath)).size === 0) throw new UserError(MESSAGES.unreadable);
  return pdfPath;
}

// Poppler exits with an error for damaged and password protected files. That
// is the presenter's file, not our fault. Not being able to start is ours.
async function pdfTool(command: string, args: string[], timeoutMs: number): Promise<string> {
  try {
    return await run(command, args, { timeoutMs });
  } catch (error) {
    if (error instanceof CommandError && error.timedOut) throw new UserError(MESSAGES.tooSlow);
    if (error instanceof CommandError && /exited with code/.test(error.message)) {
      throw new UserError(MESSAGES.unreadable);
    }
    throw error;
  }
}

async function countPages(pdfPath: string): Promise<number> {
  const info = await pdfTool("pdfinfo", [pdfPath], PDF_TOOL_TIMEOUT_MS);
  const pages = Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
  if (!Number.isInteger(pages)) throw new UserError(MESSAGES.unreadable);
  return pages;
}

// Height divided by width for each page, as displayed (rotation applied).
// A page whose size cannot be read is left as Poppler drew it.
async function pageShapes(pdfPath: string, pageCount: number): Promise<(number | null)[]> {
  const info = await pdfTool(
    "pdfinfo",
    ["-f", "1", "-l", String(pageCount), pdfPath],
    PDF_TOOL_TIMEOUT_MS,
  );
  const shapes: (number | null)[] = Array.from({ length: pageCount }, () => null);
  const rotated = new Set<number>();
  for (const match of info.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm)) {
    if (Number(match[2]) % 180 !== 0) rotated.add(Number(match[1]));
  }
  for (const match of info.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)/gm)) {
    const page = Number(match[1]);
    const [width, height] = [Number(match[2]), Number(match[3])];
    if (page < 1 || page > pageCount || !(width > 0) || !(height > 0)) continue;
    shapes[page - 1] = rotated.has(page) ? width / height : height / width;
  }
  return shapes;
}
