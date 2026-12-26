import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { readFlow } from "./flow.ts";
import { tr } from "./lang.ts";
import { diagramsIn, eventOf, flipStep, isDate, linesOf, optionOf, ownName, stepOf } from "./note-shape.ts";
import { ROOT } from "./profile.ts";

export const NOTES_DIR = join(ROOT, "notes");

export const NOTE_STATUSES = ["open", "thinking", "started", "done", "dropped"] as const;

export type Waiting = { who: string; since: string };

const NEXT_MAX = 60;

const WaitingFor = z.string().transform((text, ctx): Waiting => {
  const [, who = "", since = ""] = text.match(/^(.*\S)\s*,\s*(\S+)$/) ?? [];
  if (who && isDate(since)) return { who, since };
  ctx.addIssue({ code: "custom", message: tr('ต้องเป็น "<รอใคร>, <YYYY-MM-DD>" และ owner แปลว่ารอเจ้าของ', 'must read "<who>, <YYYY-MM-DD>", with owner for the owner') });
  return z.NEVER;
});

const ReplacedBy = z
  .string()
  .transform((s) => s.replace(/^notes\//, ""))
  .refine((s) => /^\d{4}-\d{2}-\d{2}-[^\s/]+\.md$/.test(s), { error: () => tr("ต้องเป็นชื่อไฟล์ของโน้ตที่มาแทน", "must be the file name of the note that replaces it") });

export const NoteMeta = z.object({
  kind: z.enum(["idea", "todo", "decision", "fact", "meeting", "seed", "feedback"]),
  status: z.enum(NOTE_STATUSES).default("open"),
  project: z.string().optional(),
  due: z.iso.date().optional(),
  source: z.string().optional(),
  waiting: WaitingFor.optional(),
  next: z.string().min(1).optional(),
  replaced: ReplacedBy.optional(),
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
      .map((l) => l.match(/^([\w-]+):\s*(.*)$/))
      .filter((x): x is RegExpMatchArray => !!x)
      .map((x) => [x[1]!, x[2]!.trim().replace(/^(["'])(.*)\1$/, "$2")]),
  );
}

const whyBad = (error: z.ZodError) => error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");

export const bodyOf = (text: string): string => text.replace(FRONTMATTER, "").replace(/^#\s+.+$/m, "").trim();

export type NoteFault = { problem: string; fix: string; canWait?: true };

const NOTE_LINK = /(?<![\w/.-])notes\/(\d{4}-\d{2}-\d{2}-[^\s/,()[\]|`"'<>*{}]+?\.md)\b/g;

export function checkNote(text: string, isNote: (file: string) => boolean, hasFile: (name: string) => boolean): NoteFault[] {
  const fm = frontmatter(text);
  if (!fm) return [{ problem: tr("ไม่มี frontmatter", "there is no frontmatter"), fix: tr("ขึ้นต้นไฟล์ด้วย ---, kind:, status:, ---", "start the file with ---, kind:, status:, ---") }];
  const meta = NoteMeta.safeParse(fm);
  const fields = Object.keys(NoteMeta.shape);
  const unknown = Object.keys(fm).filter((k) => !fields.includes(k));
  const lines = linesOf(bodyOf(text)).filter((l) => l.part !== null);
  const steps = lines.filter((l) => l.part === "steps").flatMap((l) => stepOf(l.text) ?? []);
  const torn = diagramsIn(linesOf(bodyOf(text))).flatMap((block) => {
    const read = readFlow(block.slice(1, -1).map((l) => l.text).join("\n"));
    return read.kind === "broken" ? [read.line] : [];
  });
  const options = lines.filter((l) => l.part === "options").flatMap((l) => optionOf(l.text) ?? []);
  const isPicking = !(meta.success && ["done", "dropped"].includes(meta.data.status)) && options.every((o) => o.state !== "done");
  const missing = !isPicking ? [] : options.flatMap((o) => (o.picture && !hasFile(o.picture) ? [o.picture] : []));
  const undated = lines.filter((l) => l.part === "story" && /^[-*]\s/.test(l.text) && !eventOf(l.text));
  const under = lines.filter((l) => /^\s+\S/.test(l.text));
  const open = steps.filter((s) => s.state === "open");
  const lost = [...new Set([...[...text.matchAll(NOTE_LINK)].map((m) => m[1]!), ...(meta.success && meta.data.replaced ? [meta.data.replaced] : [])])].filter((file) => !isNote(file));
  return [
    ...(meta.success ? [] : [{ problem: whyBad(meta.error), fix: tr("แก้ค่าใน frontmatter", "correct the value in the frontmatter") }]),
    ...unknown.map((k) => ({ problem: tr(`ไม่รู้จักช่อง ${k}:`, `${k}: is not a field`), fix: tr(`ช่องที่มี: ${fields.join(", ")}`, `the fields are ${fields.join(", ")}`) })),
    ...((fm.next?.length ?? 0) > NEXT_MAX ? [{ problem: tr(`next ยาว ${fm.next!.length} ตัวอักษร`, `next is ${fm.next!.length} characters long`), fix: tr(`เป็นข้อความบนปุ่ม ให้ไม่เกิน ${NEXT_MAX}`, `it is a button, so keep it to ${NEXT_MAX}`) }] : []),
    ...(lines.some((l) => l.part === "steps") && !steps.length ? [{ problem: tr("## Steps ไม่มีขั้นตอน", "## Steps has no step"), fix: tr("เขียนเป็น - [ ] ชื่อ · รายละเอียด", "write each as - [ ] name · detail") }] : []),
    ...(lines.some((l) => l.part === "options") && !options.length ? [{ problem: tr("## Options ไม่มีตัวเลือก", "## Options has no option"), fix: tr("เขียนเป็น - [ ] ชื่อ · ได้อะไรเสียอะไร · ภาพ.png", "write each as - [ ] name · what it gives and costs · picture.png") }] : []),
    ...(options.filter((o) => o.state === "done").length > 1 ? [{ problem: tr("## Options ถูกเลือกมากกว่าหนึ่งอัน", "more than one option is picked"), fix: tr("เหลือ [x] ไว้อันเดียว ถ้าผสมกันให้เขียนเป็นตัวเลือกใหม่", "leave one [x]; write a mix as an option of its own") }] : []),
    ...missing.map((name) => ({ problem: tr(`ไม่มีไฟล์ ${name} ในโฟลเดอร์ของโน้ต`, `there is no ${name} in the note's folder`), fix: tr("ใส่ไฟล์ในโฟลเดอร์ชื่อเดียวกับโน้ต แก้ชื่อ หรือถ้าไม่ใช่ชื่อไฟล์ให้จบบรรทัดด้วยคำอื่น", "put it in the folder named after the note, correct the name, or end the line with another word if it is not a file"), canWait: true as const })),
    ...torn.map((line) => ({ problem: tr(`flowchart อ่านไม่ได้ที่บรรทัด: ${line.slice(0, 80)}`, `the flowchart cannot be read at: ${line.slice(0, 80)}`), fix: tr("ใช้แค่กล่อง a[ชื่อ], คำถาม b{ถาม} และเส้น a -->|คำ| b ไม่เกิน 60 กล่อง ไม่มี subgraph, เส้นวนเข้ากล่องตัวเอง หรือหัวเส้น x กับ o", "use only boxes a[name], questions b{ask} and links a -->|words| b, up to 60 boxes, with no subgraph, no link from a box to itself and no x or o ends"), canWait: true as const })),
    ...undated.map((l) => ({ problem: tr(`บรรทัดใน ## Story ไม่มีวันที่จริง: ${l.text.slice(0, 80)}`, `a line in ## Story has no real date: ${l.text.slice(0, 80)}`), fix: tr("เขียนเป็น - YYYY-MM-DD เกิดอะไรขึ้น · ใคร", "write it as - YYYY-MM-DD what happened · who") })),
    ...under.map((l) => ({ problem: tr(`บรรทัดย่อหน้าใน ## Options, ## Steps หรือ ## Story จะหลุดจากข้อของมัน: ${l.text.trim().slice(0, 80)}`, `an indented line in ## Options, ## Steps or ## Story comes loose from its item: ${l.text.trim().slice(0, 80)}`), fix: tr("เขียนแต่ละข้อให้จบในบรรทัดเดียว", "keep each item on one line") })),
    ...lost.map((file) => ({ problem: tr(`ไม่มีโน้ต notes/${file}`, `there is no notes/${file}`), fix: tr("แก้ชื่อให้ตรงกับไฟล์จริง หรือเขียนโน้ตนั้น", "name the note that exists, or write it"), canWait: true as const })),
    ...(meta.success && meta.data.status === "done" && open.length
      ? [{ problem: tr(`status เป็น done แต่ยังมีขั้นตอนค้าง ${open.length} ข้อ`, `status is done with ${open.length} open steps`), fix: tr("ติ๊ก [x], ตัดออกด้วย - [ ] ~~ชื่อ~~ หรือเปิดโน้ตต่อ", "tick them, cut them with - [ ] ~~name~~, or reopen the note") }]
      : []),
  ];
}

export const isNote = (file: string): boolean => existsSync(join(NOTES_DIR, file));

export const saidOf = (file: string, faults: NoteFault[]): string => [`notes/${file}`, ...faults.map((f) => `- ${f.problem} → ${f.fix}`)].join("\n");

export function hasFileOf(file: string): (name: string) => boolean {
  let names: Set<string> | null = null;
  const list = (folder: string): string[] => {
    try {
      return readdirSync(folder, { recursive: true, encoding: "utf8" }).map((n) => n.replaceAll("\\", "/")).filter((n) => !n.split("/").some((p) => p.startsWith(".") || p === "node_modules"));
    } catch {
      return [];
    }
  };
  return (name) => (names ??= new Set(list(join(NOTES_DIR, file.replace(/\.md$/, ""))))).has(ownName(name, file));
}

export const faultsIn = (files: string[]): { file: string; faults: NoteFault[] }[] =>
  files.filter(isNote).flatMap((file) => {
    const faults = checkNote(readFileSync(join(NOTES_DIR, file), "utf8"), isNote, hasFileOf(file));
    return faults.length ? [{ file, faults }] : [];
  });

export function notesSince(at: number): string[] {
  if (!existsSync(NOTES_DIR)) return [];
  return readdirSync(NOTES_DIR).filter((f) => f.endsWith(".md") && (statSync(join(NOTES_DIR, f), { throwIfNoEntry: false })?.mtimeMs ?? 0) >= at);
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
      problems.push({ file, problem: tr("ไม่มี frontmatter", "no frontmatter") });
      continue;
    }
    const { waiting, next, replaced, ...must } = fm;
    const whole = NoteMeta.safeParse(fm);
    const meta = whole.success ? whole : NoteMeta.safeParse(must);
    if (!meta.success) {
      problems.push({ file, problem: whyBad(meta.error) });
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
  rewrite(changes.map(({ file, to }) => ({ file, text: withStatus(readFileSync(join(NOTES_DIR, file), "utf8"), to) })));
}

function rewrite(notes: { file: string; text: string }[]): void {
  const writes = notes.map(({ file, text }, i) => {
    const path = realpathSync(join(NOTES_DIR, file));
    return { path, text, tmp: join(dirname(path), `.note-${process.pid}-${i}.tmp`) };
  });
  try {
    for (const { path, text, tmp } of writes) writeFileSync(tmp, text, { mode: statSync(path).mode });
    for (const { path, tmp } of writes) renameSync(tmp, path);
  } finally {
    for (const { tmp } of writes) rmSync(tmp, { force: true });
  }
}

export type StepFlip = { file: string; at: number; line: string };

export function setStep({ file, at, line }: StepFlip): void {
  const note = readNotes().notes.find((n) => n.file === file);
  const isOpen = note && note.status !== "done" && note.status !== "dropped";
  const text = isOpen ? flipStep(readFileSync(join(NOTES_DIR, file), "utf8"), at, line) : null;
  if (text === null) throw new NotesMoved(tr(`โน้ตเปลี่ยนไปแล้ว: ${file}`, `This note has changed: ${file}`));
  rewrite([{ file, text }]);
}

export type NewNote = { title: string; kind: Note["kind"]; project?: string | undefined; due?: string | undefined; text?: string | undefined; source: string };

const SLUG_CHARS = 48;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function addNote({ title, kind, project, due, text, source }: NewNote, now = new Date()): { file: string; written: string } {
  mkdirSync(NOTES_DIR, { recursive: true });
  const words = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").slice(0, SLUG_CHARS).replace(/^-+|-+$/g, "");
  const stem = `${now.toLocaleDateString("sv-SE")}-${words || kind}`;
  const names = [`${stem}.md`, ...Array.from({ length: 98 }, (_, i) => `${stem}-${i + 2}.md`)];
  const file = names.find((name) => !existsSync(join(NOTES_DIR, name)));
  if (!file) throw new Error(tr("โน้ตชื่อนี้ในวันเดียวกันมีมากเกินไป", "there are too many notes with this name on one day"));
  const meta = [`kind: ${kind}`, "status: open", ...(project ? [`project: ${oneLine(project)}`] : []), ...(due ? [`due: ${due}`] : []), `source: ${oneLine(source)}`];
  const written = `---\n${meta.join("\n")}\n---\n# ${oneLine(title)}\n${text ? `\n${text}\n` : ""}`;
  writeFileSync(join(NOTES_DIR, file), written, { flag: "wx" });
  return { file, written };
}

export function removeNote(file: string, written: string): void {
  const path = join(NOTES_DIR, file);
  if (!existsSync(path) || readFileSync(path, "utf8") !== written) throw new NotesMoved(tr(`โน้ตเปลี่ยนไปแล้ว: ${file}`, `This note has changed: ${file}`));
  rmSync(path);
}
