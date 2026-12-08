import { posix } from "node:path";
import { XMLParser } from "fast-xml-parser";
import { unzipSync } from "fflate";
import { tidyNotes } from "./text";

// Speaker notes from a .pptx file (build plan section 12.3, step 8).
//
// The result has one entry per VISIBLE slide, in presentation order, because
// LibreOffice leaves hidden slides out of the PDF. The caller attaches notes
// only when that count equals the PDF page count. A wrong note is worse than
// no note, so anything unexpected here means "no notes", never a guess.

type Node = Record<string, unknown>;

const MAX_XML_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 200 * 1024 * 1024;
const NOTES_REL = /\/relationships\/notesSlide$/;
const SLIDE_REL = /\/relationships\/slide$/;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  preserveOrder: true,
  trimValues: false,
  // No entity expansion beyond the XML built-ins.
  processEntities: true,
  htmlEntities: false,
});

const tagOf = (node: Node): string | undefined =>
  Object.keys(node).find((key) => key !== ":@" && key !== "#text");

const childrenOf = (node: Node): Node[] => {
  const tag = tagOf(node);
  const value = tag ? node[tag] : undefined;
  return Array.isArray(value) ? (value as Node[]) : [];
};

const attr = (node: Node, name: string): string | undefined => {
  const attrs = node[":@"] as Record<string, unknown> | undefined;
  const value = attrs?.[`@${name}`];
  return value === undefined ? undefined : String(value);
};

function find(nodes: Node[], tag: string): Node[] {
  const found: Node[] = [];
  for (const node of nodes) {
    if (tagOf(node) === tag) found.push(node);
    else found.push(...find(childrenOf(node), tag));
  }
  return found;
}

// Text of a shape: runs joined, with a line break after each paragraph.
function textOf(nodes: Node[]): string {
  let text = "";
  for (const node of nodes) {
    if ("#text" in node) {
      text += String(node["#text"]);
      continue;
    }
    const tag = tagOf(node);
    if (tag === "a:br") text += "\n";
    else if (tag === "a:t") text += textOf(childrenOf(node));
    else if (tag === "a:p") text += `${collect(childrenOf(node))}\n`;
    else text += textOf(childrenOf(node));
  }
  return text;
}

// Inside a paragraph only a:t and a:br carry text.
function collect(nodes: Node[]): string {
  let text = "";
  for (const node of nodes) {
    const tag = tagOf(node);
    if (tag === "a:t") text += textOf(childrenOf(node));
    else if (tag === "a:br") text += "\n";
    else if (tag) text += collect(childrenOf(node));
  }
  return text;
}

// The notes page also holds the slide number, date and footer placeholders.
// Only the body placeholder is the presenter's own text.
function notesText(xml: string): string {
  const shapes = find(parser.parse(xml) as Node[], "p:sp");
  const bodies = shapes.filter((shape) =>
    find(childrenOf(shape), "p:ph").some((placeholder) => attr(placeholder, "type") === "body"),
  );
  return bodies.map((shape) => textOf(find(childrenOf(shape), "p:txBody"))).join("\n");
}

function relationships(xml: string): { id: string; type: string; target: string }[] {
  return find(parser.parse(xml) as Node[], "Relationship").map((node) => ({
    id: attr(node, "Id") ?? "",
    type: attr(node, "Type") ?? "",
    target: attr(node, "Target") ?? "",
  }));
}

// Resolves a relationship target against the part that owns the rels file.
function resolve(ownerPath: string, target: string): string {
  if (target.startsWith("/")) return posix.normalize(target.slice(1));
  return posix.normalize(posix.join(posix.dirname(ownerPath), target));
}

const relsPath = (part: string): string =>
  posix.join(posix.dirname(part), "_rels", `${posix.basename(part)}.rels`);

export type SlideNotes = { hidden: boolean; notes: string };

// Every slide in presentation order, with whether it is hidden.
// Returns null when the file cannot be read with confidence.
export function readPptxSlides(file: Uint8Array, maxNotes: number): SlideNotes[] | null {
  let total = 0;
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(file, {
      // Only the XML parts we need, each of a sane size (zip bomb guard).
      filter: (entry) => {
        const wanted =
          entry.name === "ppt/presentation.xml" ||
          entry.name === "ppt/_rels/presentation.xml.rels" ||
          /^ppt\/slides\/(_rels\/)?[^/]+\.xml(\.rels)?$/.test(entry.name) ||
          /^ppt\/notesSlides\/[^/]+\.xml$/.test(entry.name);
        if (!wanted || entry.originalSize > MAX_XML_BYTES) return false;
        total += entry.originalSize;
        return total <= MAX_TOTAL_BYTES;
      },
    });
  } catch {
    return null;
  }

  const read = (path: string): string | null => {
    const bytes = files[path];
    return bytes ? Buffer.from(bytes).toString("utf8") : null;
  };

  try {
    const presentation = read("ppt/presentation.xml");
    const presentationRels = read("ppt/_rels/presentation.xml.rels");
    if (!presentation || !presentationRels) return null;

    const targets = new Map(
      relationships(presentationRels)
        .filter((rel) => SLIDE_REL.test(rel.type))
        .map((rel) => [rel.id, resolve("ppt/presentation.xml", rel.target)]),
    );
    // Slide order is the order of p:sldId elements, not of the rels file.
    const ids = find(parser.parse(presentation) as Node[], "p:sldId").map((node) =>
      attr(node, "r:id"),
    );
    if (ids.length === 0) return null;

    const slides: SlideNotes[] = [];
    for (const id of ids) {
      const path = id ? targets.get(id) : undefined;
      const xml = path ? read(path) : null;
      if (!path || !xml) return null;

      const root = find(parser.parse(xml) as Node[], "p:sld")[0];
      if (!root) return null;
      const hidden = attr(root, "show") === "0" || attr(root, "show") === "false";

      let notes = "";
      const rels = read(relsPath(path));
      const notesRel = rels ? relationships(rels).find((rel) => NOTES_REL.test(rel.type)) : null;
      if (notesRel) {
        const notesXml = read(resolve(path, notesRel.target));
        // A slide that says it has notes we cannot read: do not guess.
        if (notesXml === null) return null;
        notes = tidyNotes(notesText(notesXml), maxNotes);
      }
      slides.push({ hidden, notes });
    }
    return slides;
  } catch {
    return null;
  }
}

// Notes for each PDF page, or null when they cannot be matched safely.
export function notesForPages(
  slides: SlideNotes[] | null,
  pageCount: number,
): { notes: (string | null)[] | null; reason?: string } {
  if (!slides) return { notes: null, reason: "the slide list could not be read" };
  const visible = slides.filter((slide) => !slide.hidden);
  if (visible.length !== pageCount) {
    return {
      notes: null,
      reason: `${visible.length} visible slides but ${pageCount} PDF pages`,
    };
  }
  return { notes: visible.map((slide) => slide.notes || null) };
}
