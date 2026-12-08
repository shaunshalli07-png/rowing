// Word cloud entries (build plan section 6.1): trimmed, spaces collapsed and
// lower case, so that "Mitochondria " and "mitochondria" are one word.
export function normaliseEntry(entry: string): string {
  return entry.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
}

// One participant's entries: normalised, blanks and repeats removed.
export function normaliseEntries(entries: string[]): string[] {
  return [...new Set(entries.map(normaliseEntry).filter((entry) => entry !== ""))];
}

// A short list of common English swear words. It is a first line only: a
// presenter can hide anything else from the console. Matching is by whole
// word after undoing the usual letter swaps, so "class" and "Scunthorpe" pass.
const BLOCKED = new Set([
  "arse",
  "arsehole",
  "asshole",
  "bastard",
  "bitch",
  "bollocks",
  "bullshit",
  "cock",
  "crap",
  "cunt",
  "dick",
  "dickhead",
  "fuck",
  "fucked",
  "fucker",
  "fucking",
  "motherfucker",
  "piss",
  "prick",
  "shit",
  "shite",
  "slut",
  "twat",
  "wank",
  "wanker",
  "whore",
]);

const SWAPS: Record<string, string> = {
  "0": "o",
  "1": "i",
  "3": "e",
  "4": "a",
  "5": "s",
  "7": "t",
  "@": "a",
  $: "s",
  "!": "i",
};

export function containsProfanity(entry: string): boolean {
  const plain = normaliseEntry(entry).replace(/[013457@$!]/g, (char) => SWAPS[char] ?? char);
  return plain.split(/[^a-z]+/).some((word) => BLOCKED.has(word));
}
