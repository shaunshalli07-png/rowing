import { unzipSync } from "fflate";
import type { SlideFileKind } from "@lectern/shared";

const startsWith = (bytes: Uint8Array, signature: number[]): boolean =>
  signature.every((byte, index) => bytes[index] === byte);

const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
// The stream every PowerPoint 97 to 2003 file holds, as UTF-16LE.
const PPT_STREAM = Buffer.from("PowerPoint Document", "utf16le");
const ODP_MIME = "application/vnd.oasis.opendocument.presentation";

// Lists the entries of a zip without inflating them, and reads `mimetype`
// (stored uncompressed in OpenDocument files).
function zipKind(bytes: Uint8Array): SlideFileKind | null {
  const names = new Set<string>();
  let mimetype = "";
  try {
    const picked = unzipSync(bytes, {
      filter: (file) => {
        names.add(file.name);
        return file.name === "mimetype" && file.originalSize < 200;
      },
    });
    if (picked.mimetype) mimetype = Buffer.from(picked.mimetype).toString("utf8").trim();
  } catch {
    // A zip we cannot even list. PowerPoint files start the same way, so
    // let the converter decide: it reports a damaged file properly.
    return null;
  }
  if (mimetype.startsWith(ODP_MIME)) return "odp";
  if (names.has("[Content_Types].xml") && names.has("ppt/presentation.xml")) return "pptx";
  return null;
}

export type Detected = SlideFileKind | "zip" | null;

// What the file really is, from its contents (security rule 7.9). "zip" means
// a zip container we could not read far enough to tell what it holds.
export function detectFileKind(bytes: Uint8Array): Detected {
  if (startsWith(bytes, PDF)) return "pdf";
  if (startsWith(bytes, OLE)) {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).includes(PPT_STREAM)
      ? "ppt"
      : null;
  }
  if (startsWith(bytes, ZIP)) return zipKind(bytes) ?? "zip";
  return null;
}

// True when the contents are acceptable for the kind the name claims. A
// truncated zip still passes as pptx or odp, and then fails in conversion
// with the "damaged file" message, which is the honest description.
export function contentsMatch(declared: SlideFileKind, detected: Detected): boolean {
  if (detected === declared) return true;
  return detected === "zip" && (declared === "pptx" || declared === "odp");
}

export const KIND_LABELS: Record<SlideFileKind, string> = {
  pdf: "PDF",
  pptx: "PowerPoint",
  ppt: "PowerPoint",
  odp: "OpenDocument",
};
