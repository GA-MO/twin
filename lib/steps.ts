import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

export const TASK_OPEN = "task ยังค้าง";
export const TASK_NONE = "ไม่มี task list";
export const PLAYBOOK_NAMED = "playbook for it.";
export const TASK_RULE = "one TaskCreate item per playbook step";

const TaskFile = z.object({ id: z.string(), subject: z.string(), status: z.string(), description: z.string().default("") });
export type Task = z.infer<typeof TaskFile>;

export function readTasks(tasksRoot: string, session: string): Task[] {
  const dir = join(tasksRoot, session);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .flatMap((f) => {
      try {
        const t = TaskFile.safeParse(JSON.parse(readFileSync(join(dir, f), "utf8")));
        return t.success ? [t.data] : [];
      } catch {
        return [];
      }
    });
}

export type StepRun = { id: string; session: string; checkTurns: number; steps: number | null; transcript: string | null };
export type StepWindow = { since: Date; title: string; before: number; keptSince: Date };
type Tally = { seen: number; skipped: number; reasons: string[] };
type Finish = { done: number; skipped: number; open: number; missing: number; checked: number; bare: string[] };
type Complete = { known: number; short: string[] };
export type StepSummary = { runs: number; listed: number; checkTurns: number; untraced: number; complete: Complete; steps: Map<string, Tally>; deslop: Finish; noComments: Finish };

type Finisher = { task: RegExp; skill: string; agents: string[] };
const FINISHERS = {
  deslop: { task: /deslop/i, skill: "deslop", agents: [] },
  noComments: { task: /no[\s-]?comments/i, skill: "no-comments", agents: ["comment-sicko"] },
} satisfies Record<"deslop" | "noComments", Finisher>;

const ToolUse = z.object({ type: z.literal("tool_use"), name: z.string(), input: z.record(z.string(), z.unknown()) });
const Assistant = z.object({ type: z.literal("assistant"), message: z.object({ content: z.array(z.unknown()) }) });
type Use = Omit<z.infer<typeof ToolUse>, "type">;

function readUses(transcript: string | null): Use[] | null {
  if (!transcript) return null;
  let text: string;
  try {
    text = readFileSync(transcript, "utf8");
  } catch {
    return null;
  }
  return text.split("\n").flatMap((line) => {
    if (!line.includes('"tool_use"')) return [];
    try {
      const a = Assistant.safeParse(JSON.parse(line));
      if (!a.success) return [];
      return a.data.message.content.flatMap((block) => {
        const u = ToolUse.safeParse(block);
        return u.success ? [{ name: u.data.name, input: u.data.input }] : [];
      });
    } catch {
      return [];
    }
  });
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const unprefixed = (name: string) => name.split(":").at(-1) ?? "";

function traced(u: Use, f: Finisher): boolean {
  const skillFile = `/${f.skill}/SKILL.md`;
  switch (u.name) {
    case "Skill":
      return unprefixed(str(u.input.skill)) === f.skill;
    case "Read":
      return str(u.input.file_path).endsWith(skillFile);
    case "Bash":
      return str(u.input.command).includes(skillFile);
    case "Agent":
    case "Task":
      return f.agents.includes(unprefixed(str(u.input.subagent_type)));
    default:
      return false;
  }
}

const SKIP = /^\s*skip(ped)?\b[:\s]*/i;
const NUMBERED = /^\s*(\d+)\./;
export const stepName = (subject: string) => subject.replace(NUMBERED, "").replace(/[*`]/g, "").split(/\.(?:\s|$)|:\s|\s\(/)[0]!.trim().slice(0, 60);
const finish = (): Finish => ({ done: 0, skipped: 0, open: 0, missing: 0, checked: 0, bare: [] });

function tally(f: Finish, tasks: Task[], finisher: Finisher, id: string, uses: () => Use[] | null) {
  const t = tasks.find((x) => !NUMBERED.test(x.subject) && finisher.task.test(x.subject));
  if (!t) f.missing++;
  else if (t.status !== "completed") f.open++;
  else if (SKIP.test(t.description)) f.skipped++;
  else {
    f.done++;
    const seen = uses();
    if (!seen) return;
    f.checked++;
    if (!seen.some((u) => traced(u, finisher))) f.bare.push(id);
  }
}

function listsEveryStep(tasks: Task[], steps: number): boolean {
  const numbers = new Set(tasks.map((t) => Number(NUMBERED.exec(t.subject)?.[1])));
  return Array.from({ length: steps }, (_, i) => i + 1).every((n) => numbers.has(n));
}

export function summarize(runs: StepRun[], tasksRoot: string): StepSummary {
  const s: StepSummary = { runs: runs.length, listed: 0, checkTurns: 0, untraced: 0, complete: { known: 0, short: [] }, steps: new Map(), deslop: finish(), noComments: finish() };
  for (const run of runs) {
    s.checkTurns += run.checkTurns;
    const tasks = readTasks(tasksRoot, run.session);
    if (!tasks.length) continue;
    s.listed++;
    if (run.steps) {
      s.complete.known++;
      if (!listsEveryStep(tasks, run.steps)) s.complete.short.push(run.id);
    }
    let uses: Use[] | null | undefined;
    const lazyUses = () => {
      if (uses === undefined) {
        uses = readUses(run.transcript);
        if (!uses) s.untraced++;
      }
      return uses;
    };
    tally(s.deslop, tasks, FINISHERS.deslop, run.id, lazyUses);
    tally(s.noComments, tasks, FINISHERS.noComments, run.id, lazyUses);
    for (const t of tasks.filter((x) => NUMBERED.test(x.subject))) {
      const name = stepName(t.subject);
      if (!name) continue;
      const row = s.steps.get(name) ?? { seen: 0, skipped: 0, reasons: [] };
      row.seen++;
      if (t.status === "completed" && SKIP.test(t.description)) {
        row.skipped++;
        const why = t.description.replace(SKIP, "").trim().slice(0, 50);
        if (why && !row.reasons.includes(why)) row.reasons.push(why);
      }
      s.steps.set(name, row);
    }
  }
  return s;
}

const pct = (n: number, of: number) => (of ? `${n}/${of} (${Math.round((100 * n) / of)}%)` : "-");
const finishLine = (label: string, f: Finish) => `- ${label}: ทำ ${f.done} · ข้ามพร้อมเหตุผล ${f.skipped} · ค้าง ${f.open} · ไม่มีในลิสต์ ${f.missing}`;
const EXAMPLES = 3;
const examples = (ids: string[]) => (ids.length ? [`  - เช่น ${[...new Set(ids)].slice(0, EXAMPLES).join(", ")}`] : []);

export function stepLines(s: StepSummary, w: StepWindow, top = 5): string[] {
  const notes = [
    ...(w.before ? [`- ไม่นับ ${w.before} งานที่ส่งก่อนมีกฎ task list`] : []),
    ...(w.since < w.keptSince ? [`- Claude ลบ task list ที่เก่ากว่า ${w.keptSince.toLocaleDateString("sv-SE")} แล้ว ช่วงก่อนนั้นจะนับว่าไม่มี task list`] : []),
  ];
  if (!s.runs) return [`## ${w.title}`, "- ยังไม่มีงานของ worker ที่ใช้กฎ task list ในช่วงนี้", ...notes, ""];
  const skipped = [...s.steps.entries()].filter(([, r]) => r.skipped).sort((a, b) => b[1].skipped - a[1].skipped || b[1].seen - a[1].seen).slice(0, top);
  return [
    `## ${w.title}`,
    `- worker ที่ลงขั้นของ playbook ใน task list: ${pct(s.listed, s.runs)}`,
    finishLine("deslop", s.deslop),
    finishLine("no-comments", s.noComments),
    `- ลงครบทุกขั้นของ playbook: ${pct(s.complete.known - s.complete.short.length, s.complete.known)}`,
    ...examples(s.complete.short),
    `- ติ๊กเสร็จแต่ไม่มีร่องรอยใน transcript: deslop ${pct(s.deslop.bare.length, s.deslop.checked)} · no-comments ${pct(s.noComments.bare.length, s.noComments.checked)}${s.untraced ? ` · ไม่มี transcript ให้ตรวจ ${s.untraced} งาน` : ""}`,
    ...examples([...s.deslop.bare, ...s.noComments.bare]),
    `- check turn เพราะ task ค้างหรือไม่มี task list: ${s.checkTurns}`,
    ...notes,
    ...(skipped.length ? ["- ขั้นที่ข้ามบ่อย (ข้าม/เจอ):", ...skipped.map(([name, r]) => `  - ${name}: ${r.skipped}/${r.seen}${r.reasons.length ? ` · ${r.reasons.slice(0, 2).join(" | ")}` : ""}`)] : []),
    "",
  ];
}
