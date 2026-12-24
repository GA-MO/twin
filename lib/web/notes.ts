import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { bodyOf, type Note, NOTES_DIR, readNotes } from "../notes.ts";
import { countOf, type NoteOption, type NoteShape, ownName, readShape } from "../note-shape.ts";
import { type Attached, toHtml, toInline, toPlain } from "./markdown.ts";
import { attachedTo, mediaOf } from "./media.ts";
import type { OpenRun } from "./read.ts";
import type { StagesReader } from "./stages.ts";
import type { NoteDetail, NoteOptionRow, NoteParts, NoteRow, NotesData, NoteStages, SearchHit } from "./types.ts";

const HITS = 60;
const SNIPPET = 160;

const pad = (n: number) => String(n).padStart(2, "0");
export const localDate = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const isOpen = (n: Note) => n.status !== "done" && n.status !== "dropped";

const toRow = (n: Note, shape: NoteShape | null, stages: NoteStages | null): NoteRow => {
  const changedAt = statSync(join(NOTES_DIR, n.file)).mtimeMs;
  return { file: n.file, title: n.title, kind: n.kind, status: n.status, project: n.project ?? null, date: n.file.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? localDate(changedAt), due: n.due ?? null, waiting: n.waiting ?? null, next: n.next ?? null, steps: shape && countOf(shape.steps), replaced: n.replaced ?? null, stages, changedAt, ...attachedTo(n.file) };
};

const shapeOf = (n: Note) => readShape(bodyOf(readFileSync(join(NOTES_DIR, n.file), "utf8")));

export function notesData(runs: OpenRun[], now: number, stagesOf: StagesReader): NotesData {
  const { notes, problems } = readNotes();
  return {
    today: localDate(now),
    notes: notes
      .map((n) => {
        const shape = isOpen(n) ? shapeOf(n) : null;
        return toRow(n, shape, shape && n.project ? stagesOf(n.project, shape.story) : null);
      })
      .sort((a, b) => b.date.localeCompare(a.date) || b.file.localeCompare(a.file)),
    jobs: runs.flatMap((r) => (r.note ? [{ note: r.note, job: r.job }] : [])),
    problems,
  };
}

function mentionsOf(file: string, notes: Note[]): string[] {
  const stem = file.replace(/\.md$/, "");
  const says = (text: string) => ["/", ".md", "]]"].some((end) => text.includes(`${stem}${end}`));
  return notes.filter((n) => n.file !== file && says(readFileSync(join(NOTES_DIR, n.file), "utf8"))).map((n) => n.file).reverse();
}

export function noteDetail(file: string): NoteDetail | null {
  const { notes } = readNotes();
  const note = notes.find((n) => n.file === file);
  if (!note) return null;
  const body = bodyOf(readFileSync(join(NOTES_DIR, file), "utf8"));
  const shape = readShape(body);
  const { lead, diagram, options, steps, story, rest } = shape;
  const pictureOf = (o: NoteOption) => (o.picture === null ? null : ownName(o.picture, file));
  const { media, more, docs } = mediaOf(file, body, options.flatMap((o) => pictureOf(o) ?? []));
  const optionRow = (o: NoteOption): NoteOptionRow => {
    const picture = media.find((m) => m.name === pictureOf(o))?.name ?? null;
    const name = said(o.name);
    return { ...o, picture, label: o.name, title: toPlain(name), name, detail: said(o.picture !== null && picture === null ? [o.detail, o.picture].filter(Boolean).join(" · ") : o.detail) };
  };
  const titles = new Map(notes.map((n) => [n.file, n.title]));
  const attached: Attached = { note: file, names: media.map((m) => m.name), media, docs, titleOf: (f) => titles.get(f) ?? null };
  const said = (text: string) => toInline(text, attached);
  const parts: NoteParts | null =
    note.waiting || note.next || options.length || steps.length || story.length
      ? {
          lead: said(lead),
          diagram: diagram && toHtml(diagram, attached),
          next: note.next ?? null,
          options: options.map(optionRow),
          steps: steps.map((s) => ({ ...s, name: said(s.name), detail: said(s.detail) })),
          story: story.map((e) => ({ ...e, what: said(e.what), by: said(e.by) })),
        }
      : null;
  return { note: toRow(note, shape, null), source: note.source ?? null, parts, html: toHtml(parts ? rest : body, attached), media, more, docs, mentions: mentionsOf(file, notes) };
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
