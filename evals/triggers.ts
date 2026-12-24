import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { tr } from "../lib/lang.ts";
import { PROFILE_DIR, ROOT, readProfile } from "../lib/profile.ts";
import { checkSkills } from "../lib/skills.ts";
import { fire, pool } from "../lib/triggers.ts";

const DIR = join(ROOT, "state/evals/triggers");
const OWN = join(PROFILE_DIR, "evals/triggers.json");
const EXAMPLE = join(ROOT, "evals/examples/triggers.json");
const MODEL = "opus";
const PARALLEL = 3;
const NONE = "(none)";

const Case = z.object({ prompt: z.string().trim().min(1), expect: z.string().trim().min(1).nullable(), from: z.enum(["history", "example"]) });
export type Case = z.infer<typeof Case>;
const Cases = z
  .array(Case)
  .min(1)
  .refine((cs) => new Set(cs.map((c) => c.prompt)).size === cs.length, { error: () => tr("มี prompt ซ้ำกัน: แต่ละประโยคใส่ครั้งเดียว", "a prompt is repeated: put each sentence in once") });
const Stored = z.object({ prompt: z.string(), model: z.string(), fired: z.array(z.string().nullable()), errors: z.array(z.string()).default([]) });
type Stored = z.infer<typeof Stored>;
const Last = z.record(z.string(), z.object({ pass: z.number(), total: z.number() }));

export function grade(c: Case, fired: string | null, ours: Set<string>): boolean {
  return c.expect === null ? fired === null || !ours.has(fired) : fired === c.expect;
}

export function readCases(file: string): Case[] {
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Error(tr(`${file} อ่านเป็น JSON ไม่ได้: ${(e as Error).message}`, `${file} cannot be read as JSON: ${(e as Error).message}`));
  }
  const r = Cases.safeParse(raw);
  if (!r.success) {
    const issues = r.error.issues.slice(0, 3).map((i) => `[${i.path.join(".")}] ${i.message}`).join(" · ");
    throw new Error(tr(`${file} ผิดรูป: ${issues} (แต่ละข้อ: {"prompt", "expect": ชื่อ skill หรือ null, "from": "history" | "example"})`, `${file} has the wrong shape: ${issues} (each item: {"prompt", "expect": a skill name or null, "from": "history" | "example"})`));
  }
  return r.data;
}

const readJson = <T>(file: string, schema: z.ZodType<T>): T | null => {
  try {
    const r = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
};

type Options = { reps: number; again: boolean; model: string };

export function parseOptions(args: string[]): Options {
  const o: Options = { reps: 1, again: false, model: MODEL };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--again") o.again = true;
    else if (a === "--reps" || a === "--model") {
      const v = args[++i];
      if (!v) throw new Error(tr(`${a} ต้องมีค่าตามหลัง`, `${a} needs a value after it`));
      if (a === "--model") o.model = v;
      else {
        const n = Number(v);
        if (!Number.isInteger(n) || n < 1 || n > 10) throw new Error(tr(`--reps ต้องเป็นจำนวนเต็ม 1-10 (ได้ "${v}")`, `--reps must be a whole number, 1-10 (got "${v}")`));
        o.reps = n;
      }
    } else throw new Error(tr(`ไม่รู้จัก "${a}": ใช้ eval triggers [--reps 1-10] [--model <ชื่อ>] [--again]`, `unknown option "${a}": use eval triggers [--reps 1-10] [--model <name>] [--again]`));
  }
  return o;
}

const readOr = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");
const frontOf = (file: string) => readOr(file).match(/^\uFEFF?---[\s\S]*?\n---/)?.[0] ?? "";

function routing(): string {
  const home = join(homedir(), ".claude");
  const userSkills = existsSync(join(home, "skills")) ? readdirSync(join(home, "skills")).sort().map((d) => `${d}\n${frontOf(join(home, "skills", d, "SKILL.md"))}`) : [];
  const version = Bun.spawnSync(["claude", "--version"]).stdout.toString().trim();
  return [version, ...["CLAUDE.md", "profile/CLAUDE.md", "state/mode.md"].map((f) => readOr(join(ROOT, f))), readOr(join(home, "CLAUDE.md")), readOr(join(home, "plugins/installed_plugins.json")), ...userSkills].join("\n\0");
}

export async function evalTriggers(args: string[]): Promise<string> {
  const o = parseOptions(args);
  if (!Bun.which("claude")) throw new Error(tr("ไม่เจอคำสั่ง claude ใน PATH: eval triggers ต้องใช้ Claude Code CLI", "the claude command is not in PATH: eval triggers needs the Claude Code CLI"));
  const file = existsSync(OWN) ? OWN : EXAMPLE;
  const cases = readCases(file);
  const { skills } = checkSkills(ROOT, readProfile()?.name ?? null);
  const live = skills.filter((s) => s.invocable);
  const ours = new Set(live.map((s) => s.name));
  const unknown = [...new Set(cases.flatMap((c) => (c.expect && !ours.has(c.expect) ? [c.expect] : [])))];
  if (unknown.length) throw new Error(tr(`${file} คาดว่าจะเรียก skill ที่ไม่มีหรือ model เรียกเองไม่ได้: ${unknown.join(", ")}`, `${file} expects skills that do not exist or that the model cannot call itself: ${unknown.join(", ")}`));
  const catalog = `${live.map((s) => `${s.name}\n${s.description}`).sort().join("\n\n")}\n\0${routing()}`;
  mkdirSync(DIR, { recursive: true });
  const keyOf = (c: Case) => createHash("sha256").update(JSON.stringify({ prompt: c.prompt, model: o.model, catalog })).digest("hex").slice(0, 16);
  const stored = cases.map((c) => {
    const at = join(DIR, `${keyOf(c)}.json`);
    if (o.again) rmSync(at, { force: true });
    return { at, rec: readJson(at, Stored) ?? { prompt: c.prompt, model: o.model, fired: [], errors: [] } };
  });
  const reused = stored.reduce((n, s) => n + Math.min(s.rec.fired.length, o.reps), 0);
  const jobs = stored.flatMap((s, i) =>
    Array.from({ length: Math.max(0, o.reps - s.rec.fired.length) }, () => async () => {
      const r = await fire(cases[i]!.prompt, o.model);
      if ("error" in r) s.rec.errors = [...s.rec.errors, r.error].slice(-3);
      else s.rec.fired.push(r.skill);
      writeFileSync(s.at, JSON.stringify(s.rec, null, 2));
    }),
  );
  await pool(jobs, PARALLEL);
  return report(cases, stored.map((s) => s.rec), ours, o, file === OWN ? "profile/evals/triggers.json" : "evals/examples/triggers.json", reused);
}

function report(cases: Case[], recs: Stored[], ours: Set<string>, o: Options, source: string, reused: number): string {
  const lastFile = join(DIR, `last-${createHash("sha256").update(`${source}\n${o.model}\n${o.reps}`).digest("hex").slice(0, 12)}.json`);
  const last = readJson(lastFile, Last) ?? {};
  const bySkill = new Map<string, { pass: number; total: number; lines: string[] }>();
  let pass = 0;
  let wrong = 0;
  let silent = 0;
  let total = 0;
  const errors: string[] = [];
  cases.forEach((c, i) => {
    const fired = recs[i]!.fired.slice(0, o.reps);
    const key = c.expect ?? NONE;
    const row = bySkill.get(key) ?? { pass: 0, total: 0, lines: [] };
    const ok = fired.filter((f) => grade(c, f, ours)).length;
    const misses = fired.filter((f) => !grade(c, f, ours)).map((f) => f ?? tr("ไม่เรียก", "none called"));
    row.pass += ok;
    row.total += fired.length;
    row.lines.push(`  ${ok === fired.length && fired.length ? "✓" : "✗"} ${ok}/${fired.length}${misses.length ? ` (${[...new Set(misses)].join(", ")})` : ""}${c.from === "example" ? tr(" [ตัวอย่าง]", " [example]") : ""} ${c.prompt.replace(/\s+/g, " ").slice(0, 70)}`);
    bySkill.set(key, row);
    pass += ok;
    total += fired.length;
    wrong += fired.filter((f) => f !== null && !grade(c, f, ours)).length;
    silent += fired.filter((f) => f === null && !grade(c, f, ours)).length;
    if (fired.length < o.reps) errors.push(...recs[i]!.errors.slice(-1).map((e) => `${c.prompt.slice(0, 40)}: ${e}`));
  });
  const summary = Object.fromEntries([...bySkill].map(([k, v]) => [k, { pass: v.pass, total: v.total }]));
  writeFileSync(lastFile, JSON.stringify(summary, null, 2));
  const delta = (k: string, v: { pass: number; total: number }) => {
    const before = last[k];
    return before && (before.pass !== v.pass || before.total !== v.total) ? tr(` (ครั้งก่อน ${before.pass}/${before.total})`, ` (last time ${before.pass}/${before.total})`) : "";
  };
  return [
    tr(`trigger eval · ${o.model} · ${cases.length} ประโยค × ${o.reps} รอบ · ${source}${reused ? ` · ใช้ผลเก่า ${reused} รอบ` : ""}`, `trigger eval · ${o.model} · ${cases.length} prompt${cases.length === 1 ? "" : "s"} × ${o.reps} round${o.reps === 1 ? "" : "s"} · ${source}${reused ? ` · ${reused} earlier result${reused === 1 ? "" : "s"} used again` : ""}`),
    tr(`ถูก ${pass}/${total} · เรียกผิดตัว ${wrong} · ไม่เรียก ${silent}${errors.length ? ` · error ${errors.length}` : ""}`, `right ${pass}/${total} · wrong skill ${wrong} · none called ${silent}${errors.length ? ` · ${errors.length} error${errors.length === 1 ? "" : "s"}` : ""}`),
    ...[...bySkill].flatMap(([k, v]) => [`${k} ${v.pass}/${v.total}${delta(k, v)}`, ...v.lines]),
    ...(errors.length ? [tr("error (รันซ้ำจะลองใหม่เฉพาะรอบที่ขาด):", "errors (run it again to retry only the missing rounds):"), ...errors.map((e) => `  ${e}`)] : []),
  ].join("\n");
}
