// A failure the presenter caused or can fix. The message is shown to them as
// it is, so it must be plain and must not leak paths or tool output. Any
// other error is treated as a fault on our side and the job is retried.
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

// The job was taken over by another worker, or removed. Stop quietly.
export class LostJobError extends Error {
  constructor() {
    super("The job is no longer claimed by this worker.");
    this.name = "LostJobError";
  }
}

export const MESSAGES = {
  unsupported: "Upload a PDF, PowerPoint (.pptx or .ppt) or OpenDocument (.odp) file.",
  mismatch: (kind: string) =>
    `This file is not a real ${kind} file. Its contents do not match its name. Export it again and upload the new file.`,
  unreadable:
    "We could not open this file. It may be damaged or password protected. Try exporting it to PDF and uploading that.",
  tooSlow: "This file took too long to convert. Try exporting it to PDF and uploading that.",
  empty: "This file has no pages.",
  tooManyPages: (pages: number, max: number) =>
    `This file has ${pages} pages. The most you can upload at once is ${max}.`,
  tooLarge: (maxMb: number) => `This file is too large. Files can be up to ${maxMb} MB.`,
  deckFull: (max: number) =>
    `Adding these slides would take the deck over ${max} items. Remove some items or upload fewer pages.`,
  fault: "Something went wrong while converting this file. Try uploading it again.",
} as const;
