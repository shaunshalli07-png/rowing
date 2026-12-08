// Product name. Change it here only (docs/DECISIONS.md, decision 1).
export const APP_NAME = "Lectern";

export const JOIN_CODE_LENGTH = 6;

// Build plan section 12.1.
export const MAX_ITEMS_PER_DECK = 300;

// Direct image upload (section 12.4). Kept under the 10 MB request body limit
// that Next.js applies to requests passing through the proxy.
export const MAX_IMAGE_UPLOAD_MB = 8;
export const IMAGE_UPLOAD_MIME_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export const SLIDE_WIDTH_PX = 1920;
export const THUMB_WIDTH_PX = 320;
export const SLIDE_WEBP_QUALITY = 82;

// Slide files converted by the worker (build plan section 12.1).
export const MAX_SLIDE_FILE_MB = 60;
export const MAX_PAGES_PER_UPLOAD = 200;
export const SLIDE_FILE_KINDS = ["pdf", "pptx", "ppt", "odp"] as const;
export type SlideFileKind = (typeof SLIDE_FILE_KINDS)[number];

// The kind a file claims to be, from its name. The worker checks the
// contents against this before converting anything.
export function slideFileKind(filename: string): SlideFileKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(filename.trim())?.[1]?.toLowerCase();
  return SLIDE_FILE_KINDS.find((kind) => kind === extension) ?? null;
}

export function isKeynoteFile(filename: string): boolean {
  return /\.key$/i.test(filename.trim());
}

export const CONVERSION_STATUSES = ["queued", "processing", "done", "failed"] as const;
export type ConversionStatus = (typeof CONVERSION_STATUSES)[number];
