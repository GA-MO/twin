import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { tr } from "./lang.ts";
import { ROOT } from "./profile.ts";

export const NOTES_DIR = join(ROOT, "notes");

export const NOTE_STATUSES = ["open", "thinking", "started", "done", "dropped"] as const;

export const NoteMeta = z.object({
  kind: z.enum(["idea", "todo", "decision", "fact", "meeting", "seed", "feedback"]),
  status: z.enum(NOTE_STATUSES).default("open"),
  project: z.string().optional(),
  due: z.iso.date().optional(),
  source: z.string().optional(),
});

export type Note = z.infer<typeof NoteMeta> & { file: string; title: string };
export type NoteStatus = Note["status"];
export type NoteChange = { file: string; from: NoteStatus; to: NoteStatus };
export type NoteProblem = { file: string; problem: string };

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;

function frontmatter(text: string): Record<string, string> | null {
  const m = text.match(FRONTMATTER);
  if (!m) return null;
  return Object.fromEntries(
    m[1]!
      .split("\n")
      .map((l) => l.match(/^(\w+):\s*(.*)$/))
      .filter((x): x is RegExpMatchArray => !!x)
      .map((x) => [x[1]!, x[2]!.trim()]),
  );
}

export function readNotes(): { notes: Note[]; problems: NoteProblem[]; orphans: string[] } {
  if (!existsSync(NOTES_DIR)) return { notes: [], problems: [], orphans: [] };
  const notes: Note[] = [];
  const problems: NoteProblem[] = [];
  const entries = readdirSync(NOTES_DIR, { withFileTypes: true });
  const files = entries.filter((e) => !e.isDirectory() && e.name.endsWith(".md")).map((e) => e.name).sort();
  const stems = new Set(files.map((f) => f.slice(0, -3)));
  const orphans = entries.filter((e) => e.isDirectory() && !e.name.startsWith(".") && !stems.has(e.name)).map((e) => e.name).sort();
  for (const file of files) {
    const text = readFileSync(join(NOTES_DIR, file), "utf8");
    const fm = frontmatter(text);
    if (!fm) {
      problems.push({ file, problem: "ไม่มี frontmatter" });
      continue;
    }
    const meta = NoteMeta.safeParse(fm);
    if (!meta.success) {
      problems.push({ file, problem: meta.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
      continue;
    }
    const title = text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? file.replace(/\.md$/, "");
    notes.push({ ...meta.data, file, title });
  }
  return { notes, problems, orphans };
}

export class NotesMoved extends Error {}

const withStatus = (text: string, status: NoteStatus) =>
  text.replace(FRONTMATTER, (_, meta: string) => {
    const line = `status: ${status}`;
    return `---\n${/^status:.*$/m.test(meta) ? meta.replace(/^status:.*$/gm, line) : `${meta}\n${line}`}\n---\n`;
  });

export function setNoteStatus(changes: NoteChange[]): void {
  const now = new Map(readNotes().notes.map((n) => [n.file, n.status]));
  const moved = changes.filter((c) => now.get(c.file) !== c.from);
  if (moved.length) throw new NotesMoved(tr(`โน้ตเปลี่ยนไปแล้ว: ${moved.map((c) => c.file).join(", ")}`, `These notes have changed: ${moved.map((c) => c.file).join(", ")}`));
  const writes = changes.map(({ file, to }, i) => {
    const path = realpathSync(join(NOTES_DIR, file));
    return { path, to, tmp: join(dirname(path), `.status-${process.pid}-${i}.tmp`) };
  });
  try {
    for (const { path, to, tmp } of writes) writeFileSync(tmp, withStatus(readFileSync(path, "utf8"), to), { mode: statSync(path).mode });
    for (const { path, tmp } of writes) renameSync(tmp, path);
  } finally {
    for (const { tmp } of writes) rmSync(tmp, { force: true });
  }
}
