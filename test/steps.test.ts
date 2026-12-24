import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promptContext, readUses, skillAsks, type StepContext, type StepRun, stepLines, stepName, summarize, type Task } from "../lib/steps.ts";
import { sandbox, type Sandbox } from "./harness.ts";

let root = "";
let s: Sandbox;

const W = { since: new Date("2026-11-21"), title: "steps", before: 0, keptSince: new Date("2026-11-01") };

const task = (id: number, subject: string, status: string, description = "") => ({ id: String(id), subject, status, description, blocks: [], blockedBy: [] });

const run = (session: string, over: Partial<StepRun> = {}): StepRun => ({ id: `run-${session}`, session, checkTurns: 0, steps: null, transcript: null, ...over });

const use = (name: string, input: object) => JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "ok" }, { type: "tool_use", id: "t", name, input }] } });

function transcript(name: string, lines: string[]): string {
  const file = join(root, `${name}.jsonl`);
  writeFileSync(file, lines.join("\n"));
  return file;
}

const steps3 = ["1. Reproduce", "2. Plan the fix", "3. Verify"].map((subject, i) => task(i + 1, subject, "completed"));
const finishers = [task(8, "deslop before last commit", "completed"), task(9, "no-comments before review", "completed")];

function session(name: string, tasks: object[]) {
  mkdirSync(join(root, name), { recursive: true });
  tasks.forEach((t, i) => writeFileSync(join(root, name, `${i + 1}.json`), JSON.stringify(t)));
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "twin-steps-"));
  session("a", [
    task(1, "1. `how` over the affected subsystem.", "completed"),
    task(2, "2. `architect` for parallel design exploration.", "completed", "skip: Size (one agent)"),
    task(3, "deslop before last commit", "completed"),
    task(4, "no-comments before review", "completed", "skip: no comments added"),
  ]);
  session("b", [
    task(1, "1. `how` over the affected subsystem.", "completed"),
    task(2, "2. `architect` for parallel design exploration.", "completed", "Skip: design settled"),
    task(3, "deslop before last commit", "pending"),
  ]);
  mkdirSync(join(root, "broken"));
  writeFileSync(join(root, "broken", "1.json"), "{not json");
  s = sandbox("twin-steps-cmd-");
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  s.remove();
});

test("the summary counts listed runs, finishes of deslop and no-comments, and the steps skipped most with their reasons", () => {
  const text = stepLines(summarize([run("a", { checkTurns: 0 }), run("b", { checkTurns: 1 }), run("none", { checkTurns: 1 }), run("broken", { checkTurns: 0 })], root), W).join("\n");
  expect(text).toContain("task list: 2/4 (50%)");
  expect(text).toContain("deslop: ทำ 1 · ข้ามพร้อมเหตุผล 0 · ค้าง 1 · ไม่มีในลิสต์ 0");
  expect(text).toContain("no-comments: ทำ 0 · ข้ามพร้อมเหตุผล 1 · ค้าง 0 · ไม่มีในลิสต์ 1");
  expect(text).toContain("check turn เพราะ task ค้าง ไม่มี task list หรือไม่ได้เรียก skill: 2");
  expect(text).toContain("architect for parallel design exploration: 2/2 · Size (one agent) | design settled");
  expect(text).not.toContain("how over");
});

test("a run counts as listing every step only when its task list numbers each step of its playbook, and a playbook that was not found shows - instead of 0", () => {
  session("full", steps3);
  session("gap", [steps3[0]!, steps3[2]!, task(4, "4. Extra step past the playbook", "completed")]);
  session("twice", [steps3[0]!, steps3[0]!, steps3[2]!]);
  const known = stepLines(summarize([run("full", { steps: 3 }), run("gap", { steps: 3 }), run("twice", { steps: 3 }), run("a", { steps: null })], root), W).join("\n");
  expect(known).toContain("- ลงครบทุกขั้นของ playbook: 1/3 (33%)\n  - เช่น run-gap, run-twice");
  const unknown = stepLines(summarize([run("full"), run("gap")], root), W).join("\n");
  expect(unknown).toContain("- ลงครบทุกขั้นของ playbook: -\n");
});

test("deslop and no-comments ticked done count as traced only from a Skill call, a read of their SKILL.md, or for no-comments a comment-sicko agent; a missing or unreadable transcript is named, not counted", () => {
  session("skill", [...steps3, ...finishers]);
  session("read", [...steps3, ...finishers]);
  session("bare", [...steps3, ...finishers]);
  session("lost", [...steps3, ...finishers]);
  session("dir", [...steps3, ...finishers]);
  session("skipped", [...steps3, task(8, "deslop before last commit", "completed", "skip: no code changed"), task(9, "no-comments before review", "pending")]);
  const runs = [
    run("skill", { transcript: transcript("skill", [use("Skill", { skill: "pstack:deslop" }), use("Agent", { description: "x", prompt: "y", subagent_type: "pstack:comment-sicko" })]) }),
    run("read", { transcript: transcript("read", ["{not json", "", use("Read", { file_path: "/p/pstack/0.9.93/skills/deslop/SKILL.md" }), use("Bash", { command: "cat /p/skills/no-comments/SKILL.md" })]) }),
    run("bare", {
      transcript: transcript("bare", [
        JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content: "see deslop/SKILL.md and comment-sicko" }] } }),
        use("Skill", { skill: "deslop-extra" }),
        use("Read", { file_path: "/p/deslop/SKILL.md.bak" }),
        use("Agent", { subagent_type: "comment-sicko-lite" }),
        use("Skill", { skill: 42 }),
        use("Bash", {}),
      ]),
    }),
    run("lost", { transcript: join(root, "nowhere.jsonl") }),
    run("dir", { transcript: root }),
    run("skipped"),
  ];
  const text = stepLines(summarize(runs, root), W).join("\n");
  expect(text).toContain("deslop: ทำ 5 · ข้ามพร้อมเหตุผล 1 · ค้าง 0 · ไม่มีในลิสต์ 0");
  expect(text).toContain("- ติ๊กเสร็จแต่ไม่มีร่องรอยใน transcript: deslop 1/3 (33%) · no-comments 1/3 (33%) · ไม่มี transcript ให้ตรวจ 2 งาน\n  - เช่น run-bare\n");
});

test("with no transcripts at all the trace line shows - instead of 0", () => {
  session("untraced-a", [...steps3, ...finishers]);
  session("untraced-b", [...steps3, ...finishers]);
  const text = stepLines(summarize([run("untraced-a"), run("untraced-b", { transcript: join(root, "gone.jsonl") })], root), W).join("\n");
  expect(text).toContain("- ติ๊กเสร็จแต่ไม่มีร่องรอยใน transcript: deslop - · no-comments - · ไม่มี transcript ให้ตรวจ 2 งาน");
});

test("no runs in the window says so instead of showing zeros", () => {
  expect(stepLines(summarize([], root), W).join("\n")).toContain("ยังไม่มีงานของ worker");
});

test("runs sent before the task-list rule, and a window older than what Claude keeps, are named instead of read as zero", () => {
  const text = stepLines(summarize([], root), { ...W, since: new Date("2026-10-01"), before: 39 }).join("\n");
  expect(text).toContain("ไม่นับ 39 งานที่ส่งก่อนมีกฎ task list");
  expect(text).toContain("Claude ลบ task list ที่เก่ากว่า 2026-11-01");
});

test("a step name drops its number and markup and keeps dotted words, and a bare number is no name", () => {
  expect(stepName("1. `how` over the affected subsystem.")).toBe("how over the affected subsystem");
  expect(stepName("4. Verify on the matching surface (e.g. lib/foo.ts v1.2)")).toBe("Verify on the matching surface");
  expect(stepName("2. Plan the fix: architect first")).toBe("Plan the fix");
  expect(stepName("1.")).toBe("");
});

test("audit steps refuses a date that is not real, in the future, or an unknown argument, and names what it got", () => {
  for (const [args, said] of [
    [["--since", "2026-02-30"], "2026-02-30"],
    [["--since", "21/11/2026"], "21/11/2026"],
    [["--since"], 'ได้ ""'],
    [["--since", "2999-01-01"], "ยังไม่ถึง"],
    [["--since", "2026-11-01", "extra"], "ไม่รู้จัก extra"],
  ] as const) {
    const r = s.twin(["audit", "steps", ...args]);
    expect(r.code).toBe(1);
    expect(r.err).toContain(said);
  }
  const ok = s.twin(["audit", "steps", "--since", "2026-11-01"]);
  expect(ok.code).toBe(0);
  expect(ok.out).toContain("ขั้นของ playbook (worker ตั้งแต่ 2026-11-01)");
});

const ctx = (over: Partial<StepContext>): StepContext => ({ playbook: "feature", kind: "feature", size: "medium", changed: [], verify: false, ...over });
const t = (id: number, subject: string, status = "completed", description = ""): Task => ({ id: String(id), subject, status, description });
const asked = (c: StepContext, tasks: Task[], uses: string[] | null) => skillAsks(c, tasks, uses ? (readUses(transcript(`asks-${Math.random()}`, uses)) ?? []) : null).join("\n");

test("the brief's prompt gives the playbook and Size a skill step is judged by, and a lean prompt gives none", () => {
  expect(promptContext("งานชนิด bug. Run poteto-mode's bug-fix playbook for it. Size ใหญ่. Precedence", "bug", ["a.ts"], true)).toEqual({ playbook: "bug-fix", kind: "bug", size: "large", changed: ["a.ts"], verify: true });
  expect(promptContext("Work by the contract's method rules. Size huge.", undefined, [], false)).toEqual({ playbook: null, kind: undefined, size: null, changed: [], verify: false });
});

test("a required skill that never ran gets a check turn whatever its task says, and one that ran or has no transcript to read does not", () => {
  const how = [t(1, "1. `how` over the affected subsystem.", "completed", "read the files directly")];
  expect(asked(ctx({}), how, [use("Read", { file_path: "/src/a.ts" })])).toContain("how was not run");
  expect(asked(ctx({}), how, [use("Skill", { skill: "pstack:how" })])).not.toContain("how was not run");
  expect(asked(ctx({}), how, [use("Read", { file_path: "/p/skills/how/SKILL.md" })])).not.toContain("how was not run");
  expect(asked(ctx({}), how, null)).not.toContain("was not run");
  expect(asked(ctx({ playbook: "bug-fix", kind: "bug" }), [], [use("Skill", { skill: "how" })])).toContain("why was not run");
  expect(asked(ctx({ playbook: "bug-fix", kind: "ci" }), [t(2, "why: regression history", "completed", "skip: not a regression")], [use("Skill", { skill: "how" })])).not.toMatch(/why was not run|item ของ why/);
  expect(asked(ctx({ size: "large" }), [t(2, "2. `architect` for parallel design exploration.", "completed", "skip: one agent")], [use("Skill", { skill: "how" })])).toContain("architect was not run");
  expect(asked(ctx({ changed: ["src/a.tsx", "src/b.d.ts"] }), [], [])).toContain("typescript-best-practices was not run");
  expect(asked(ctx({ changed: ["src/b.d.ts", ".twin-scratch/x.ts", "a.css"] }), [], [])).not.toContain("typescript-best-practices");
  expect(asked(ctx({ kind: "ui-figma", verify: true }), [], [use("Skill", { skill: "how" })])).toContain("verify was not run");
  expect(asked(ctx({ kind: "ui-figma", verify: true }), [], [use("Read", { file_path: "/w/.claude/skills/verify/SKILL.md" })])).not.toContain("verify was not run");
  expect(asked(ctx({ kind: "ui-figma", verify: false }), [], [])).not.toContain("verify was not run");
  expect(asked(ctx({ playbook: "prototype", kind: "design", verify: true }), [], [])).not.toContain("verify was not run");
});

test("a listed skill needs its item, done with a trace or skipped with a reason; ticked done with no trace gets a check turn", () => {
  const base = [use("Skill", { skill: "how" })];
  const items = (architect: Task) => [architect, t(3, "blast-radius", "completed", "skip: nothing imports it"), t(8, "deslop", "completed", "skip: x"), t(9, "no-comments", "completed", "skip: x")];
  expect(asked(ctx({}), items(t(2, "2. `architect` for parallel design exploration.", "completed", "skip: one function, nothing crosses")), base)).toBe("");
  expect(asked(ctx({}), items(t(2, "2. `architect` for parallel design exploration.", "completed", "sketched two shapes")), base)).toContain("#2 architect is ticked done with no trace");
  expect(asked(ctx({}), [...items(t(2, "2. `architect` for parallel design exploration.", "completed", "skip: nothing crosses a boundary")), t(5, "Document how architect output is stored", "completed")], base)).toBe("");
  expect(asked(ctx({}), items(t(2, "2. `architect` for parallel design exploration.", "pending")), base)).toBe("");
  expect(asked(ctx({}), [], base)).toContain("the task list has no item for architect");
  expect(asked(ctx({ size: "small" }), [t(1, "1. `how` over the affected subsystem.", "completed", "skip: one CSS line"), t(8, "deslop", "completed", "skip: x"), t(9, "no-comments", "completed", "skip: x")], [])).toBe("");
  expect(asked(ctx({ playbook: "prototype", kind: "design" }), [t(8, "deslop", "completed", "skip: x"), t(9, "no-comments", "completed", "skip: x")], [])).toBe("");
  expect(asked(ctx({ playbook: null }), [], [])).toBe("");
});

test("audit counts, per skill, the runs it was due in and the ones with a trace", () => {
  session("use-a", [...steps3, ...finishers]);
  session("use-b", [...steps3, ...finishers]);
  const runs = [
    run("use-a", { context: ctx({}), transcript: transcript("use-a", [use("Skill", { skill: "pstack:how" }), use("Skill", { skill: "deslop" })]) }),
    run("use-b", { context: ctx({ size: "small" }), transcript: transcript("use-b", [use("Edit", { file_path: "/x/a.ts", old_string: "a", new_string: "b" })]) }),
    run("use-c", { context: ctx({}) }),
  ];
  const text = stepLines(summarize(runs, root), W).join("\n");
  expect(text).toContain("(เรียกจริง/งานที่เข้าเงื่อนไข รวมที่ข้ามพร้อมเหตุผล): how 1/2 · architect 0/1 · blast-radius 0/1 · deslop 1/2 · no-comments 0/2 · typescript-best-practices 0/1");
});

const inEnglish = <T>(work: () => T): T => {
  process.env.TWIN_LANG = "en";
  try {
    return work();
  } finally {
    process.env.TWIN_LANG = "th";
  }
};

test("an owner who writes English reads the step summary in English", () => {
  session("full-en", [...steps3, ...finishers]);
  const text = inEnglish(() => stepLines(summarize([run("full-en", { steps: 3 })], root), { ...W, since: new Date("2026-10-01"), before: 1 }).join("\n"));
  expect(text).not.toMatch(/\p{Script=Thai}/u);
  expect(text).toContain("- workers that put the playbook steps in the task list: 1/1 (100%)");
  expect(text).toContain("1 run with no transcript to check");
  expect(text).toContain("- not counted: 1 run sent before the task list rule");
});
