// Converts one file on this machine and reports what came out, without
// touching storage or the database. For checking a troublesome file, and for
// timing the worker inside its container:
//
//   node --import tsx scripts/convert-local.ts fixtures/fifty-slides.pptx --max-seconds 90
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { slideFileKind } from "@lectern/shared";
import { convertFile } from "../src/convert";

const [file, ...flags] = process.argv.slice(2);
const kind = file ? slideFileKind(file) : null;
if (!file || !kind) {
  console.error("Usage: convert-local.ts <file.pdf|pptx|ppt|odp> [--max-seconds N]");
  process.exit(2);
}
const limitIndex = flags.indexOf("--max-seconds");
const maxSeconds = limitIndex >= 0 ? Number(flags[limitIndex + 1]) : null;

const workDir = await mkdtemp(join(tmpdir(), "convert-local-"));
const started = Date.now();
try {
  const inputPath = join(workDir, `original.${kind}`);
  await copyFile(resolve(file), inputPath);
  let bytes = 0;
  let withNotes = 0;
  const pages = await convertFile({
    inputPath,
    kind,
    workDir,
    profileId: "local",
    log: (message) => console.log(message),
    onPage: async (page) => {
      bytes += page.image.length + page.thumb.length;
      if (page.speakerNotes) withNotes += 1;
    },
  });
  const seconds = (Date.now() - started) / 1000;
  const peakMb = Math.round(process.resourceUsage().maxRSS / 1024);
  console.log(
    `${basename(file)}: ${pages} pages, ${withNotes} with notes, ${(bytes / 1024).toFixed(0)} kB of images, ${seconds.toFixed(1)} s, peak memory of this process ${peakMb} MB.`,
  );
  if (maxSeconds !== null && seconds > maxSeconds) {
    console.error(`Slower than the ${maxSeconds} s allowed.`);
    process.exitCode = 1;
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await rm(workDir, { recursive: true, force: true });
}
