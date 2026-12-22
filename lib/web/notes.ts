import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type Note, NOTES_DIR, readNotes } from "../notes.ts";
import { toHtml } from "./markdown.ts";
import { attachedTo, mediaOf } from "./media.ts";
import type { OpenRun } from "./read.ts";
import type { NoteDetail, NoteRow, NotesData, SearchHit } from "./types.ts";

const HITS = 60;
const SNIPPET = 160;

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const toRow = (n: Note): NoteRow => {
  const changedAt = statSync(join(NOTES_DIR, n.file)).mtimeMs;
  return { file: n.file, title: n.title, kind: n.kind, status: n.status, project: n.project ?? null, date: n.file.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? localDate(changedAt), due: n.due ?? null, changedAt, ...attachedTo(n.file) };
};

export function notesData(runs: OpenRun[], now: number): NotesData {
  const { notes, problems } = readNotes();
  return {
    today: localDate(now),
    notes: notes.map(toRow).sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file)),
    jobs: runs.flatMap((r) => (r.note ? [{ note: r.note, job: r.job }] : [])),
    problems,
  };
}

export const bodyOf = (text: string) => text.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/^#\s+.+$/m, "").trim();

export function noteDetail(file: string): NoteDetail | null {
  const note = readNotes().notes.find((n) => n.file === file);
  if (!note) return null;
  const body = bodyOf(readFileSync(join(NOTES_DIR, file), "utf8"));
  const { media, more } = mediaOf(file, body);
  return { note: toRow(note), source: note.source ?? null, html: toHtml(body, { note: file, names: media.map((m) => m.name) }), media, more };
}

function snippet(body: string, word: string): string {
  const line = body.split("\n").find((l) => l.toLowerCase().includes(word)) ?? "";
  const plain = line.replace(/^[\s#>*+-]+/, "").replace(/[*_`]+/g, "").trim();
  const at = plain.toLowerCase().indexOf(word);
  const from = Math.max(0, at - SNIPPET / 3);
  return `${from ? "…" : ""}${plain.slice(from, from + SNIPPET)}${plain.length > from + SNIPPET ? "…" : ""}`;
}

export function searchNotes(query: string): SearchHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const [first] = words;
  if (!first) return [];
  return readNotes()
    .notes.toReversed()
    .flatMap((n) => {
      const body = bodyOf(readFileSync(join(NOTES_DIR, n.file), "utf8"));
      const title = `${n.title} ${n.project ?? ""}`.toLowerCase();
      const all = `${title}\n${body.toLowerCase()}`;
      if (!words.every((w) => all.includes(w))) return [];
      return [{ file: n.file, line: snippet(body, words.find((w) => !title.includes(w)) ?? first), isTitle: words.every((w) => title.includes(w)) }];
    })
    .sort((a, b) => Number(b.isTitle) - Number(a.isTitle))
    .slice(0, HITS)
    .map(({ file, line }) => ({ file, line }));
}
