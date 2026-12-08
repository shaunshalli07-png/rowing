// Page text for alt text: one line, single spaces.
export function collapseWhitespace(text: string, max: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, max).trim();
}

// Speaker notes keep their paragraphs.
export function tidyNotes(text: string, max: number): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/[^\S\n]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max)
    .trim();
}
