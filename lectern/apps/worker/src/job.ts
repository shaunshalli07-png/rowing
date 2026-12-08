import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MAX_ITEMS_PER_DECK, MAX_SLIDE_FILE_MB, slideFileKind, type Tables } from "@lectern/shared";
import { convertFile, type ConvertedPage } from "./convert";
import { LostJobError, MESSAGES, UserError } from "./errors";

export type Job = Tables<"conversion_jobs">;

export type PageRecord = {
  image_path: string;
  thumb_path: string;
  width: number;
  height: number;
  extracted_text: string | null;
  speaker_notes: string | null;
};

// Everything the job needs from outside, so the flow can be tested without
// Supabase.
export type JobStore = {
  download(path: string): Promise<Buffer>;
  uploadSlide(path: string, data: Buffer): Promise<void>;
  removeSlides(paths: string[]): Promise<void>;
  itemCount(deckId: string): Promise<number>;
  // False when the job is no longer ours.
  touch(job: Job): Promise<boolean>;
  // Throws an error whose message contains "deck_full" when there is no room.
  complete(job: Job, pages: PageRecord[]): Promise<void>;
  fail(job: Job, message: string, retry: boolean): Promise<string>;
};

export type JobOutcome = "done" | "failed" | "queued" | "lost";

type Options = { tmpRoot?: string; officeTimeoutMs?: number; log?: (message: string) => void };

const TOUCH_EVERY_PAGES = 10;

// Runs one claimed job from download to database (build plan section 12.3,
// steps 2 to 11). Never throws: every ending is reported to the store.
export async function processJob(
  job: Job,
  store: JobStore,
  options: Options = {},
): Promise<JobOutcome> {
  const log = options.log ?? ((message: string) => console.log(`[job ${job.id}] ${message}`));
  const uploaded: string[] = [];
  let workDir: string | null = null;

  try {
    const kind = slideFileKind(job.original_name ?? job.original_path);
    if (!kind) throw new UserError(MESSAGES.unsupported);

    // A directory for this job alone.
    await mkdir(options.tmpRoot ?? tmpdir(), { recursive: true });
    workDir = await mkdtemp(join(options.tmpRoot ?? tmpdir(), `job-${job.id}-`));

    const original = await store.download(job.original_path);
    if (original.length === 0) throw new UserError(MESSAGES.unreadable);
    if (original.length > MAX_SLIDE_FILE_MB * 1024 * 1024) {
      throw new UserError(MESSAGES.tooLarge(MAX_SLIDE_FILE_MB));
    }
    // A fixed name: the presenter's file name never reaches a command line.
    const inputPath = join(workDir, `original.${kind}`);
    await writeFile(inputPath, original);

    const existing = await store.itemCount(job.deck_id);
    const base = `${job.workspace_id}/${job.deck_id}/${job.id}`;
    const pages: PageRecord[] = [];

    await convertFile({
      inputPath,
      kind,
      workDir,
      profileId: job.id,
      officeTimeoutMs: options.officeTimeoutMs,
      log,
      onPage: async (page: ConvertedPage, index: number, total: number) => {
        if (index === 0) {
          // Known as soon as the page count is: fail before uploading anything.
          if (existing + total > MAX_ITEMS_PER_DECK) {
            throw new UserError(MESSAGES.deckFull(MAX_ITEMS_PER_DECK));
          }
          log(`Converting ${total} pages.`);
        }
        if (index % TOUCH_EVERY_PAGES === 0 && !(await store.touch(job))) throw new LostJobError();

        const image_path = `${base}/${index + 1}.webp`;
        const thumb_path = `${base}/${index + 1}.thumb.webp`;
        uploaded.push(image_path, thumb_path);
        await store.uploadSlide(image_path, page.image);
        await store.uploadSlide(thumb_path, page.thumb);
        pages.push({
          image_path,
          thumb_path,
          width: page.width,
          height: page.height,
          extracted_text: page.extractedText,
          speaker_notes: page.speakerNotes,
        });
      },
    });

    try {
      await store.complete(job, pages);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("deck_full")) throw new UserError(MESSAGES.deckFull(MAX_ITEMS_PER_DECK));
      if (message.includes("job_not_claimed") || message.includes("job_not_found")) {
        throw new LostJobError();
      }
      throw error;
    }
    log(`Done: ${pages.length} slides.`);
    return "done";
  } catch (error) {
    if (error instanceof LostJobError) {
      log("Stopped: the job was taken over or removed.");
      // Whoever holds the job now writes to the same paths. Leave them.
      return "lost";
    }
    const userFacing = error instanceof UserError;
    // The detail stays in the log. The presenter gets the safe message.
    log(`Failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    let status = "failed";
    try {
      status = await store.fail(job, userFacing ? error.message : MESSAGES.fault, !userFacing);
    } catch (failError) {
      log(`Could not record the failure: ${String(failError)}`);
    }
    if (status === "failed" && uploaded.length > 0) {
      await store.removeSlides(uploaded).catch(() => undefined);
    }
    return status === "queued" ? "queued" : status === "failed" ? "failed" : "lost";
  } finally {
    if (workDir) await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
