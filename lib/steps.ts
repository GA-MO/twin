import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { type Size, sizeOf } from "./labels.ts";
import { tr } from "./lang.ts";
import { SKILL_MISSING } from "./marks.ts";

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

export type StepRun = { id: string; session: string; checkTurns: number; steps: number | null; transcript: string | null; context?: StepContext };
export type StepWindow = { since: Date; title: string; before: number; keptSince: Date };
type Tally = { seen: number; skipped: number; reasons: string[] };
type Finish = { done: number; skipped: number; open: number; missing: number; checked: number; bare: string[] };
type Complete = { known: number; short: string[] };
type Usage = { due: number; traced: number; checked: number };
export type StepSummary = { runs: number; listed: number; checkTurns: number; untraced: number; complete: Complete; steps: Map<string, Tally>; deslop: Finish; noComments: Finish; skills: Map<string, Usage> };

type Need = "required" | "listed";
export type StepContext = { playbook: string | null; kind: string | undefined; size: Size | null; changed: string[]; verify: boolean };
export const VERIFY_SKILL = ".claude/skills/verify";
export const DRIVEN_KIND = /^(ui|bug|feature|feel|ci)/;
export const verifySkillAt = (repo: string, ref: string) => Bun.spawnSync(["git", "-C", repo, "cat-file", "-e", `${ref}:${VERIFY_SKILL}/SKILL.md`]).exitCode === 0;
type Finisher = { task: RegExp; skill: string; agents: string[] };
type SkillStep = Finisher & { rule: string; need: (c: StepContext) => Need | null };

const CODE_PLAYBOOKS = new Set(["feature", "bug-fix", "refactoring"]);
const TS_SOURCE = /\.(ts|tsx|mts|cts)$/;
const TS_SKIP = /\.d\.ts$|(^|\/)\.twin-scratch\//;
const FINISHERS = {
  deslop: { skill: "deslop", task: /deslop/i, agents: [], rule: "deslop: before the last commit", need: (c) => (c.playbook ? "listed" : null) },
  noComments: { skill: "no-comments", task: /no[\s-]?comments/i, agents: ["comment-sicko"], rule: "no-comments: before review, or before the last commit when no reviewer runs", need: (c) => (c.playbook ? "listed" : null) },
} satisfies Record<"deslop" | "noComments", SkillStep>;
const named = (skill: string) => new RegExp(`^\\s*(\\d+\\.\\s*)?[\`*]*${skill}\\b|\`${skill}\`|\\*\\*${skill}\\*\\*`, "i");
const code = (c: StepContext) => c.playbook !== null && CODE_PLAYBOOKS.has(c.playbook);

export const SKILL_STEPS: readonly SkillStep[] = [
  {
    skill: "how",
    task: named("how"),
    agents: [],
    rule: "how: before changing code, on the feature, bug-fix and refactoring playbooks, over the code the task changes, as the skill says (its read-only explainer subagents included); it ends in its Overview, Key Concepts, How It Works, Where Things Live and Gotchas. Reading the files yourself is not this step. Required at medium and large",
    need: (c) => (code(c) ? (c.size === "small" ? "listed" : "required") : null),
  },
  {
    skill: "why",
    task: named("why"),
    agents: [],
    rule: "why: on the bug-fix playbook, for the history of what broke. Required on a bug brief at medium and large",
    need: (c) => (c.playbook === "bug-fix" ? (c.kind === "bug" && c.size !== "small" ? "required" : "listed") : null),
  },
  {
    skill: "architect",
    task: named("architect"),
    agents: [],
    rule: "architect: at large, in full, arena included, before code that crosses a module boundary (required). At medium, when the change crosses a function or module boundary, run the architect skill (Skill tool or its SKILL.md) in your own thread, with its Phase B done by you instead of arena: ground with how, sketch at least two structurally different shapes as types and signatures, screen each against its references/design-red-flags.md, pick the one with the smaller interface that hides more, and write why in the item's description; skip only when nothing crosses a function boundary, saying so",
    need: (c) => (code(c) ? (c.size === "large" ? "required" : c.size === "medium" ? "listed" : null) : null),
  },
  {
    skill: "tdd",
    task: named("tdd"),
    agents: [],
    rule: "tdd: on the bug-fix playbook when the bug has a cheap test path; the failing test is committed before the fix",
    need: (c) => (c.playbook === "bug-fix" ? "listed" : null),
  },
  {
    skill: "blast-radius",
    task: /blast[\s-]?radius/i,
    agents: [],
    rule: "blast-radius: keep an item at medium and large; run it when the diff changes code other files import, before you design against what it does, and otherwise skip it saying nothing imported changed",
    need: (c) => (code(c) && c.size !== "small" ? "listed" : null),
  },
  {
    skill: "typescript-best-practices",
    task: /typescript[\s-]?best[\s-]?practices/i,
    agents: [],
    rule: "typescript-best-practices: whenever the diff changes a .ts or .tsx file, before writing it (required; it does not load by itself)",
    need: (c) => (c.playbook && c.changed.some((f) => TS_SOURCE.test(f) && !TS_SKIP.test(f)) ? "required" : null),
  },
  {
    skill: "verify",
    task: named("verify"),
    agents: [],
    rule: `verify: the project's own verification skill (${VERIFY_SKILL}/), when the project has one and the brief is a ui, bug, feature, feel or ci kind: launch, drive and capture evidence through it, and take the ledger's evidence from its Evidence step; fix its feature map in this change when it sent you the wrong way (required)`,
    need: (c) => (c.playbook && c.verify && DRIVEN_KIND.test(c.kind ?? "") ? "required" : null),
  },
  FINISHERS.deslop,
  FINISHERS.noComments,
];

const PLAYBOOK_IN = /Run poteto-mode's (\S+) playbook for it\./;
const SIZE_IN = /\bSize (\S+?)\. Precedence\b/;
export function promptContext(prompt: string, kind: string | undefined, changed: string[], verify: boolean): StepContext {
  return { playbook: PLAYBOOK_IN.exec(prompt)?.[1] ?? null, kind, size: sizeOf(SIZE_IN.exec(prompt)?.[1] ?? ""), changed, verify };
}

const ToolUse = z.object({ type: z.literal("tool_use"), name: z.string(), input: z.record(z.string(), z.unknown()) });
const Assistant = z.object({ type: z.literal("assistant"), message: z.object({ content: z.array(z.unknown()) }) });
type Use = z.infer<typeof ToolUse>;

export function readUses(transcript: string | null): Use[] | null {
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
        return u.success ? [u.data] : [];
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

export function skillAsks(c: StepContext, tasks: Task[], uses: Use[] | null): string[] {
  return SKILL_STEPS.flatMap((step) => {
    const need = step.need(c);
    if (!need) return [];
    const seen = uses ? uses.some((u) => traced(u, step)) : null;
    if (seen) return [];
    if (need === "required") return seen === null ? [] : [`${SKILL_MISSING}: ${step.skill} was not run (${step.rule}). Run it with the Skill tool, or open its SKILL.md and follow it. This job cannot skip it.`];
    const items = tasks.filter((x) => step.task.test(x.subject));
    if (!items.length) return [`${SKILL_MISSING}: the task list has no item for ${step.skill} (${step.rule}). Add it and do it, or set it completed with "skip: <reason>".`];
    if (seen === null || items.some((t) => t.status !== "completed" || SKIP.test(t.description))) return [];
    return [`${SKILL_MISSING}: ${items.map((t) => `#${t.id}`).join(" ")} ${step.skill} is ticked done with no trace of the skill. Run it with the Skill tool, or open its SKILL.md and follow it, or put "skip: <reason>" in the description.`];
  });
}

const EDITS = new Set(["Edit", "Write", "MultiEdit", "NotebookEdit"]);
const edited = (uses: Use[] | null) => (uses ?? []).filter((u) => EDITS.has(u.name)).map((u) => str(u.input.file_path));

function usage(map: Map<string, Usage>, context: StepContext, uses: () => Use[] | null) {
  const c = context.changed.length ? context : { ...context, changed: edited(uses()) };
  for (const step of SKILL_STEPS) {
    if (!step.need(c)) continue;
    const u = map.get(step.skill) ?? { due: 0, traced: 0, checked: 0 };
    u.due++;
    const seen = uses();
    if (seen) {
      u.checked++;
      if (seen.some((x) => traced(x, step))) u.traced++;
    }
    map.set(step.skill, u);
  }
}

function listsEveryStep(tasks: Task[], steps: number): boolean {
  const numbers = new Set(tasks.map((t) => Number(NUMBERED.exec(t.subject)?.[1])));
  return Array.from({ length: steps }, (_, i) => i + 1).every((n) => numbers.has(n));
}

export function summarize(runs: StepRun[], tasksRoot: string): StepSummary {
  const s: StepSummary = { runs: runs.length, listed: 0, checkTurns: 0, untraced: 0, complete: { known: 0, short: [] }, steps: new Map(), deslop: finish(), noComments: finish(), skills: new Map() };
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
    if (run.context) usage(s.skills, run.context, lazyUses);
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
const finishLine = (label: string, f: Finish) => tr(`- ${label}: ทำ ${f.done} · ข้ามพร้อมเหตุผล ${f.skipped} · ค้าง ${f.open} · ไม่มีในลิสต์ ${f.missing}`, `- ${label}: done ${f.done} · skipped with a reason ${f.skipped} · open ${f.open} · not in the list ${f.missing}`);
const EXAMPLES = 3;
const examples = (ids: string[]) => (ids.length ? [`  - ${tr("เช่น", "for example")} ${[...new Set(ids)].slice(0, EXAMPLES).join(", ")}`] : []);

export function stepLines(s: StepSummary, w: StepWindow, top = 5): string[] {
  const notes = [
    ...(w.before ? [tr(`- ไม่นับ ${w.before} งานที่ส่งก่อนมีกฎ task list`, `- not counted: ${w.before} run${w.before === 1 ? "" : "s"} sent before the task list rule`)] : []),
    ...(w.since < w.keptSince ? [tr(`- Claude ลบ task list ที่เก่ากว่า ${w.keptSince.toLocaleDateString("sv-SE")} แล้ว ช่วงก่อนนั้นจะนับว่าไม่มี task list`, `- Claude has deleted task lists older than ${w.keptSince.toLocaleDateString("sv-SE")}; runs before that count as having none`)] : []),
  ];
  if (!s.runs) return [`## ${w.title}`, tr("- ยังไม่มีงานของ worker ที่ใช้กฎ task list ในช่วงนี้", "- no worker run under the task list rule in this period yet"), ...notes, ""];
  const skipped = [...s.steps.entries()].filter(([, r]) => r.skipped).sort((a, b) => b[1].skipped - a[1].skipped || b[1].seen - a[1].seen).slice(0, top);
  return [
    `## ${w.title}`,
    tr(`- worker ที่ลงขั้นของ playbook ใน task list: ${pct(s.listed, s.runs)}`, `- workers that put the playbook steps in the task list: ${pct(s.listed, s.runs)}`),
    finishLine("deslop", s.deslop),
    finishLine("no-comments", s.noComments),
    tr(`- ลงครบทุกขั้นของ playbook: ${pct(s.complete.known - s.complete.short.length, s.complete.known)}`, `- every playbook step listed: ${pct(s.complete.known - s.complete.short.length, s.complete.known)}`),
    ...examples(s.complete.short),
    `- ${tr("ติ๊กเสร็จแต่ไม่มีร่องรอยใน transcript", "ticked as done with no trace in the transcript")}: deslop ${pct(s.deslop.bare.length, s.deslop.checked)} · no-comments ${pct(s.noComments.bare.length, s.noComments.checked)}${s.untraced ? tr(` · ไม่มี transcript ให้ตรวจ ${s.untraced} งาน`, ` · ${s.untraced} run${s.untraced === 1 ? "" : "s"} with no transcript to check`) : ""}`,
    ...examples([...s.deslop.bare, ...s.noComments.bare]),
    ...(s.skills.size ? [`- ${tr("skill ที่ contract สั่ง (เรียกจริง/งานที่เข้าเงื่อนไข รวมที่ข้ามพร้อมเหตุผล)", "skills the contract asks for (really called/runs they apply to, skips with a reason included)")}: ${[...s.skills.entries()].map(([k, u]) => `${k} ${u.traced}/${u.checked}${u.due > u.checked ? tr(` (ไม่มี transcript ${u.due - u.checked})`, ` (no transcript ${u.due - u.checked})`) : ""}`).join(" · ")}`] : []),
    tr(`- check turn เพราะ task ค้าง ไม่มี task list หรือไม่ได้เรียก skill: ${s.checkTurns}`, `- check turns for open tasks, no task list or a skill not called: ${s.checkTurns}`),
    ...notes,
    ...(skipped.length ? [tr("- ขั้นที่ข้ามบ่อย (ข้าม/เจอ):", "- steps skipped often (skipped/seen):"), ...skipped.map(([name, r]) => `  - ${name}: ${r.skipped}/${r.seen}${r.reasons.length ? ` · ${r.reasons.slice(0, 2).join(" | ")}` : ""}`)] : []),
    "",
  ];
}
