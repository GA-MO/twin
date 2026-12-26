const UNSEEN = /[\p{Cc}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufe00-\ufe0d\ufeff\ufff9-\ufffb\u{e0000}-\u{e0fff}]/gu;
const QUOTES = /["\p{Pi}\p{Pf}\u201a\u201e\u2033\u2036\u275b-\u275e\u301d-\u301f\uff02`]/gu;

export const seenOnly = (text: string): string =>
  text
    .replace(/\r\n?/g, "\n")
    .replace(UNSEEN, (c) => (c === "\n" ? c : c === "\t" ? "  " : ""))
    .replace(/\n{3,}/g, "\n\n");

export function oneLine(text: string, max: number): string {
  const line = text.replace(/[\p{C}\s]+/gu, " ").replace(QUOTES, "'").trim();
  return line.length > max ? `${line.slice(0, max)}…` : line;
}
