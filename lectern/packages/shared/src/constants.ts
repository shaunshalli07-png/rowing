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
