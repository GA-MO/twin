import type { Sheet } from "./types.ts";

export const ROWS = 200;
const COLUMNS = 40;
const CELL = 1_000;

function split(text: string, comma: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let isQuoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (isQuoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else isQuoted = false;
    } else if (c === '"' && cell === "") isQuoted = true;
    else if (c === comma) {
      row.push(cell);
      cell = "";
    } else if (c === "\n") {
      rows.push([...row, cell]);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows;
}

export function readSheet(raw: string): Sheet {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.trim()) return { rows: [], of: 0 };
  const top = text.slice(0, 5_000);
  const widths = (c: string) => split(top, c).map((r) => r.length);
  const [comma = ","] = [",", ";", "\t"].sort((a, b) => widths(b)[0]! - widths(a)[0]! || Math.max(...widths(b)) - Math.max(...widths(a)));
  const rows = split(text, comma)
    .map((r) => r.slice(0, COLUMNS).map((c) => c.trim().slice(0, CELL)))
    .filter((r) => r.some(Boolean));
  const shown = rows.slice(0, ROWS);
  const used = Array.from({ length: COLUMNS }, (_, i) => i).filter((i) => shown.some((r) => r[i]));
  return { rows: shown.map((r) => used.map((i) => r[i] ?? "")), of: rows.length };
}
