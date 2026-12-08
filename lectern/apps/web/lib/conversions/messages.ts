import { MAX_SLIDE_FILE_MB, isKeynoteFile, slideFileKind } from "@lectern/shared";

export const SLIDE_FILE_HELP =
  "Upload a PDF, PowerPoint (.pptx or .ppt) or OpenDocument (.odp) file, or PNG, JPEG or WebP images.";

export const KEYNOTE_HELP =
  "Keynote files are not supported. In Keynote, choose File, Export To, PDF, then upload the PDF.";

// Shown once, at upload time (build plan section 12.5).
export const FLATTENED_NOTICE =
  "Animations and transitions are not kept. Each slide becomes one image showing its final state.";

// Why a file cannot be uploaded for conversion, or null when it can.
// Used in the browser before uploading and again on the server.
export function slideFileProblem(name: string, sizeBytes: number, maxMb = MAX_SLIDE_FILE_MB) {
  if (isKeynoteFile(name)) return { code: "keynote_not_supported", message: KEYNOTE_HELP };
  if (!slideFileKind(name)) return { code: "unsupported_file", message: SLIDE_FILE_HELP };
  if (sizeBytes <= 0) return { code: "empty_file", message: "That file is empty." };
  if (sizeBytes > maxMb * 1024 * 1024) {
    return { code: "file_too_large", message: `Files can be up to ${maxMb} MB.` };
  }
  return null;
}
