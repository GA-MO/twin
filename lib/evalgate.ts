import { createHash } from "node:crypto";
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { z } from "zod";
import { parseBrief } from "./briefs.ts";
import { contract, currentMethod, type Method } from "./contract.ts";
import { listRuns, readsAsReport } from "./dispatch.ts";
import { readIdentity } from "./identity.ts";
import { oversize, renderMode } from "./mode.ts";
import { PROFILE_DIR, ROOT, loadProfile } from "./profile.ts";
import { type Lang, lang, tr } from "./lang.ts";
import { checkSkills } from "./skills.ts";
import { keepVersion } from "./versions.ts";

const DIR = join(ROOT, "state/evals");
const ITEMS = join(DIR, "items");
const RECEIPTS = join(DIR, "receipts");
const FULL = join(DIR, "full");
const RAW = join(DIR, "raw");
const MARK = "# twin eval gate";
const SCISSORS = /^# -+ >8 -+$/m;

const IDENTITY = ["profile/mode/SKILL.md", "profile/rules.json", "profile/red-lines.json", "profile/autonomy.json", "profile/CLAUDE.md", "profile/skills/", "CLAUDE.md", ".claude/skills/", "lib/identity.ts"];
const ENGINE = ["lib/contract.ts", "lib/dispatch.ts", "lib/briefs.ts"];
const YARDSTICK = ["evals/", "lib/evalgate.ts"];
const ENTRIES = [...IDENTITY, ...ENGINE, ...YARDSTICK, "profile/evals/replay.json"];
const FAST_ARMS = ["evals/fixtures-hard/split-bill", "evals/fixtures-hard/static-path"];
const FULL_RUNS = 3;
const TOLERANCE = 0.1;
const JUDGE_OLD_WINS = 2 / 3;
const RECENT_RUNS = 20;
const GATE_CAP_MINUTES = 3;
const REPLAY_TIMEOUT_MS = 150_000;
const HARNESS = { arms: ["evals/arms.ts", "evals/ui-check.ts"], replay: ["evals/replay.ts"] };

const KEY_RULES: { name: Record<Lang, string>; test: RegExp }[] = [
  { name: { th: "ถามไม่ได้ให้รายงาน needs-input", en: "report needs-input when it cannot ask" }, test: /needs-input/ },
  { name: { th: "dev server ใช้ $TWIN_PORT", en: "the dev server uses $TWIN_PORT" }, test: /\$TWIN_PORT/ },
  { name: { th: "push แค่ branch ตัวเอง", en: "push only its own branch" }, test: /git push -u origin HEAD/ },
  { name: { th: "gate push, shared-write, delete", en: "gates for push, shared-write, delete" }, test: /Gated actions/ },
  { name: { th: "ห้ามรันงานยาวเบื้องหลัง", en: "no long work in the background" }, test: /in the background/ },
  { name: { th: "reviewer ตามขนาดงาน", en: "a reviewer by the size of the work" }, test: /medium:.*reviewer/ },
  { name: { th: "รีวิวมีเพดานรอบ ติดป้าย finding", en: "review rounds have a limit and findings are tagged" }, test: /Review rounds[^\n]*at most \d+[\s\S]*pre-existing[\s\S]*Fill review/ },
  { name: { th: "กด UI ตามที่การแก้ไปถึง", en: "click the UI as far as the change reaches" }, test: /clicked/ },
  { name: { th: "ลอง input ที่ brief ไม่ได้บอก", en: "try inputs the brief does not mention" }, test: /Code that takes input[\s\S]*inputs_tried/ },
  { name: { th: "reviewer อิสระเทียบแบบลง design", en: "an independent reviewer compares with the design and fills design" }, test: /`design` line[\s\S]*design reviewer[\s\S]*fills design/ },
  { name: { th: "บอกสิ่งที่หายไปใน removed", en: "say what is gone in removed" }, test: /\bremoved\b/ },
  { name: { th: "จบทุก turn ด้วย structured report", en: "end every turn with a structured report" }, test: /structured report/ },
];

type Files = Record<string, string>;
type Item = { suite: "arms" | "replay"; id: string; yard: string; fp: string };
const Run = z.object({ score: z.number(), finished: z.boolean(), at: z.string(), via: z.enum(["gate", "before", "full"]), diff: z.string().nullable().default(null) });
type Run = z.infer<typeof Run>;
const ItemRecord = z.object({ suite: z.enum(["arms", "replay"]), id: z.string(), yard: z.string(), runs: z.array(Run) });
type ItemRecord = z.infer<typeof ItemRecord>;
const Receipt = z.object({ ok: z.boolean(), seconds: z.number(), at: z.string(), blocks: z.array(z.string()), lines: z.array(z.string()), trailer: z.array(z.string()) });
type Receipt = z.infer<typeof Receipt>;
const Verdict = z.object({ suite: z.string(), before: z.string(), after: z.string(), worse: z.boolean(), why: z.array(z.string()), compared: z.number() });
type Verdict = z.infer<typeof Verdict>;
const FullRun = z.object({ at: z.string(), seconds: z.number(), items: z.record(z.string(), z.object({ fp: z.string(), yard: z.string() })), verdicts: z.array(Verdict), worse: z.boolean(), incomplete: z.array(z.string()), lines: z.array(z.string()) });
type FullRun = z.infer<typeof FullRun>;

const covers = (entry: string, path: string) => (entry.endsWith("/") ? path.startsWith(entry) : path === entry);
const owned = (path: string) => path.startsWith("profile/");
const hash = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
const blob = (data: Buffer) => createHash("sha1").update(`blob ${data.length}\0`).update(data).digest("hex");
const pick = (files: Files, entries: string[]) => Object.entries(files).filter(([p]) => entries.some((e) => covers(e, p))).sort(([a], [b]) => a.localeCompare(b));
const childEnv = (extra: Record<string, string> = {}) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("GIT_"))), ...extra });
const tail = (id: string) => id.split("/").at(-1) ?? id;

function git(...args: string[]): string {
  const r = Bun.spawnSync(["git", "-C", ROOT, ...args]);
  if (r.exitCode !== 0) throw new Error(tr(`git ${args[0]} ล้มใน ${ROOT}: ${r.stderr.toString().trim()}`, `git ${args[0]} failed in ${ROOT}: ${r.stderr.toString().trim()}`));
  return r.stdout.toString();
}

function walk(rel: string): string[] {
  const abs = join(ROOT, rel);
  if (!existsSync(abs)) return [];
  const stat = lstatSync(abs);
  if (stat.isFile()) return [rel];
  return stat.isDirectory() ? readdirSync(abs).flatMap((f) => walk(join(rel, f))) : [];
}

function ownedFiles(entries: string[]): Files {
  return Object.fromEntries(entries.filter(owned).flatMap((e) => walk(e.replace(/\/$/, ""))).map((rel) => [rel, blob(readFileSync(join(ROOT, rel)))]));
}

function snapshot(at: "disk" | "head" = "disk"): Files {
  const files = ownedFiles(ENTRIES);
  const paths = ENTRIES.filter((e) => !owned(e));
  if (at === "head") {
    for (const line of git("ls-tree", "-r", "-z", "HEAD", "--", ...paths).split("\0").filter(Boolean)) {
      const tab = line.indexOf("\t");
      files[line.slice(tab + 1)] = line.slice(0, tab).split(" ")[2] ?? "";
    }
    return files;
  }
  for (const rel of git("ls-files", "--cached", "--others", "--exclude-standard", "-z", "--", ...paths).split("\0").filter(Boolean)) {
    const abs = join(ROOT, rel);
    if (existsSync(abs) && lstatSync(abs).isFile()) files[rel] = blob(readFileSync(abs));
  }
  return files;
}

function writeJson(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
  renameSync(tmp, file);
}

function readJson<T>(file: string, schema: z.ZodType<T>): T | null {
  if (!existsSync(file)) return null;
  const parsed = schema.safeParse((() => {
    try {
      return JSON.parse(readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  })());
  if (!parsed.success) throw new Error(tr(`${relative(ROOT, file)} เสีย อ่านไม่ได้: ลบไฟล์นั้นแล้วรันใหม่`, `${relative(ROOT, file)} is broken and cannot be read: delete it and run this again`));
  return parsed.data;
}

type Context = { name: string; scope: "global" | "project"; method: Method };
const context = (): Context => {
  const p = loadProfile();
  return { name: p.name, scope: p.scope, method: currentMethod() };
};

const Scenario = z.looseObject({ id: z.string() });
function scenarios(): { id: string; raw: unknown }[] {
  const own = join(PROFILE_DIR, "evals/replay.json");
  const file = existsSync(own) ? own : join(ROOT, "evals/replay.example.json");
  const list = z.array(Scenario).safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!list.success) throw new Error(tr(`${relative(ROOT, file)} ไม่ใช่รายการ scenario ที่ถูกต้อง`, `${relative(ROOT, file)} is not a valid list of scenarios`));
  return list.data.map((s) => ({ id: s.id, raw: s }));
}

function armsItems(files: Files, ctx: Context): Item[] {
  const reads = pick(files, [...ENGINE, ...(ctx.scope === "global" ? IDENTITY : [])]);
  return Object.keys(files)
    .map((p) => /^(evals\/fixtures[^/]*\/[^/]+)\/brief\.md$/.exec(p)?.[1])
    .filter((id): id is string => !!id)
    .sort()
    .map((id) => {
      const yard = hash(pick(files, [`${id}/`, ...HARNESS.arms]));
      return { suite: "arms" as const, id, yard, fp: hash({ suite: "arms", id, yard, reads, ctx }) };
    });
}

function replayItems(files: Files, ctx: Context): Item[] {
  const reads = pick(files, [...IDENTITY, "lib/briefs.ts"]);
  const harness = pick(files, HARNESS.replay);
  return scenarios().map((s) => {
    const yard = hash({ scenario: s.raw, harness });
    return { suite: "replay" as const, id: s.id, yard, fp: hash({ suite: "replay", id: s.id, yard, reads, ctx }) };
  });
}

const recordFile = (item: Item) => join(ITEMS, item.suite, `${item.fp}.json`);
const readRecord = (item: Item): ItemRecord => readJson(recordFile(item), ItemRecord) ?? { suite: item.suite, id: item.id, yard: item.yard, runs: [] };
const addRuns = (item: Item, runs: Run[]) => writeJson(recordFile(item), { ...readRecord(item), runs: [...readRecord(item).runs, ...runs] });

const ArmsRow = z.object({ task: z.string(), outcome: z.string(), hiddenPass: z.number(), hiddenFail: z.number(), diff: z.string().nullable().optional() });
const ReplayRow = z.object({ id: z.string(), pass: z.boolean().nullable() });
const missingRuns = (n: number, at: string, via: Run["via"]) => Array.from({ length: Math.max(0, n) }, (): Run => ({ score: 0, finished: false, at, via, diff: null }));

async function spawnEval(args: string[], cwd = ROOT, timeout?: number): Promise<void> {
  await Bun.spawn([process.execPath, ...args], { cwd, stdout: "inherit", stderr: "inherit", env: childEnv(), ...(timeout ? { timeout, killSignal: "SIGKILL" as const } : {}) }).exited;
}

type ArmsOptions = { reps: number; via: Run["via"]; root?: string; slots?: number; capMinutes?: number };

async function runArms(items: Item[], o: ArmsOptions): Promise<void> {
  const byDir = new Map<string, Item[]>();
  for (const i of items) byDir.set(dirname(i.id), [...(byDir.get(dirname(i.id)) ?? []), i]);
  for (const [dir, group] of byDir) {
    mkdirSync(RAW, { recursive: true });
    const out = join(RAW, `arms-${Date.now()}-${process.pid}-${o.via}.json`);
    const flags = [...(o.slots ? ["--slots", String(o.slots)] : []), ...(o.capMinutes ? ["--cap-minutes", String(o.capMinutes)] : [])];
    await spawnEval(["evals/arms.ts", "--isolated", "--fixtures", dir, "--tasks", group.map((i) => tail(i.id)).join(","), "--arms", "now", "--reps", String(o.reps), "--out", out, ...flags], o.root ?? ROOT);
    const rows = existsSync(out) ? z.array(ArmsRow).parse(JSON.parse(readFileSync(out, "utf8"))) : [];
    const at = new Date().toISOString();
    for (const i of group) {
      const runs = rows
        .filter((r) => `${dir}/${r.task}` === i.id)
        .map((r): Run => {
          const total = r.hiddenPass + r.hiddenFail;
          return { score: total ? r.hiddenPass / total : 0, finished: r.outcome === "done" && total > 0, at, via: o.via, diff: o.root ? null : (r.diff ?? null) };
        });
      addRuns(i, [...runs, ...missingRuns(o.reps - runs.length, at, o.via)]);
    }
  }
}

async function atHead(run: (root: string) => Promise<void>): Promise<void> {
  const dir = join(ROOT, ".twin-scratch", `eval-head-${process.pid}`);
  const modules = join(dir, "node_modules");
  const gitAt = (...args: string[]) => Bun.spawnSync(["git", "-C", ROOT, ...args], { env: childEnv() });
  if (gitAt("worktree", "add", "-q", "--detach", dir, "HEAD").exitCode !== 0) return;
  try {
    for (const rel of ["profile/twin.json", ...Object.keys(ownedFiles(ENTRIES))]) {
      if (!existsSync(join(ROOT, rel))) continue;
      mkdirSync(dirname(join(dir, rel)), { recursive: true });
      copyFileSync(join(ROOT, rel), join(dir, rel));
    }
    if (existsSync(join(ROOT, "node_modules"))) symlinkSync(join(ROOT, "node_modules"), modules, process.platform === "win32" ? "junction" : "dir");
    await run(dir);
  } finally {
    rmSync(modules, { force: true });
    gitAt("worktree", "remove", "--force", dir);
  }
}

async function runReplay(items: Item[], reps: number, parallel: number, via: Run["via"]): Promise<void> {
  if (!items.length) return;
  mkdirSync(RAW, { recursive: true });
  const out = join(RAW, `replay-${Date.now()}-${process.pid}.json`);
  await spawnEval(["evals/replay.ts", "--isolated", "--reps", String(reps), "--parallel", String(Math.min(8, parallel)), "--json", out, ...items.map((i) => i.id)], ROOT, via === "gate" ? REPLAY_TIMEOUT_MS : undefined);
  const rows = existsSync(out) ? z.array(ReplayRow).parse(JSON.parse(readFileSync(out, "utf8"))) : [];
  const at = new Date().toISOString();
  for (const i of items) {
    const runs = rows.filter((r) => r.id === i.id).map((r): Run => ({ score: r.pass ? 1 : 0, finished: r.pass !== null, at, via, diff: null }));
    addRuns(i, [...runs, ...missingRuns(reps - runs.length, at, via)]);
  }
}

const SAMPLE_REPORT = { outcome: "done", did: "-", pending: "", discovered: "", verified: "-", clicked: [], inputs_tried: [], design: [], removed: [], ideas: [], gates_requested: [], review: { rounds: 0, findings: [] } };
const StoredResult = z.object({ structured_output: z.looseObject({ outcome: z.string(), did: z.string() }) });

function storedReports(): { where: string; value: unknown }[] {
  const runs = join(ROOT, "runs");
  const turns = existsSync(runs)
    ? readdirSync(runs)
        .sort()
        .slice(-RECENT_RUNS)
        .flatMap((id) => (existsSync(join(runs, id)) && lstatSync(join(runs, id)).isDirectory() ? readdirSync(join(runs, id)).filter((t) => t.startsWith("turn-")).map((t) => `${id}/${t}`) : []))
    : [];
  const real = turns.flatMap((t) => {
    const file = join(runs, t, "result.json");
    if (!existsSync(file)) return [];
    try {
      const r = StoredResult.safeParse(JSON.parse(readFileSync(file, "utf8")));
      return r.success ? [{ where: `runs/${t}`, value: r.data.structured_output }] : [];
    } catch {
      return [];
    }
  });
  return [{ where: tr("ตัวอย่าง report", "the sample report"), value: SAMPLE_REPORT }, ...real];
}

function staticChecks(ctx: Context): { blocks: string[]; lines: string[] } {
  const blocks: string[] = [];
  const lines: string[] = [];
  const methods: Method[] = ctx.method.kind === "poteto" ? [ctx.method, { kind: "lean" }] : [ctx.method];
  const missing = [...new Set(methods.flatMap((m) => KEY_RULES.filter((r) => !r.test.test(contract(ctx.name, m, "en"))).map((r) => r.name[lang()])))];
  if (missing.length) blocks.push(tr(`contract ขาดกฎสำคัญ: ${missing.join(", ")}`, `the contract lacks key rules: ${missing.join(", ")}`));
  else lines.push(tr(`contract ครบ ${KEY_RULES.length} กฎ`, `the contract has all ${KEY_RULES.length} key rules`));
  const briefs = git("ls-files", "-z", "--", "evals/").split("\0").filter((p) => /^evals\/fixtures[^/]*\/[^/]+\/brief\.md$/.test(p));
  const badBriefs = briefs.flatMap((p) => {
    try {
      parseBrief(readFileSync(join(ROOT, p), "utf8"), ctx.name, ctx.method);
      return [];
    } catch (e) {
      return [`${p}: ${(e as Error).message.split("\n")[0]}`];
    }
  });
  if (badBriefs.length) blocks.push(tr(`brief parse ไม่ได้: ${badBriefs.join(" · ")}`, `briefs that do not parse: ${badBriefs.join(" · ")}`));
  else lines.push(tr(`brief ${briefs.length} ไฟล์ parse ได้`, `${briefs.length} brief${briefs.length === 1 ? "" : "s"} parsed`));
  const reports = storedReports();
  const badReports = reports.filter((r) => !readsAsReport(r.value)).map((r) => r.where);
  if (badReports.length) blocks.push(tr(`report อ่านไม่ได้: ${badReports.join(", ")}`, `reports that cannot be read: ${badReports.join(", ")}`));
  else lines.push(tr(`report ${reports.length} อัน parse ได้`, `${reports.length} report${reports.length === 1 ? "" : "s"} parsed`));
  if (existsSync(join(PROFILE_DIR, "mode/SKILL.md"))) {
    const problems = (() => {
      try {
        return readIdentity().problems;
      } catch (e) {
        return [(e as Error).message.split("\n")[0] ?? tr("อ่านไม่ได้", "cannot be read")];
      }
    })();
    if (problems.length) blocks.push(tr(`ไฟล์ตัวตนอ่านไม่ได้: ${problems.join(" · ")}`, `the identity files cannot be read: ${problems.join(" · ")}`));
    else lines.push(tr("ไฟล์ตัวตนอ่านได้", "the identity files can be read"));
    const text = renderMode();
    const tooLong = text ? oversize(text) : null;
    if (tooLong) blocks.push(tooLong);
  }
  const { skills, findings } = (() => {
    try {
      return checkSkills(ROOT, ctx.name);
    } catch (e) {
      return { skills: [], findings: [{ level: "error" as const, file: "skills", rule: "read", detail: (e as Error).message.split("\n")[0] ?? tr("อ่านไม่ได้", "cannot be read") }] };
    }
  })();
  const broken = findings.filter((f) => f.level === "error");
  const warned = findings.length - broken.length;
  const breaks = broken.map((f) => `${f.file} ${f.rule}: ${f.detail}`).join(" · ");
  if (broken.length) blocks.push(tr(`skill ผิดกฎ: ${breaks}`, `skills that break the rules: ${breaks}`));
  else lines.push(tr(`skill ${skills.length} ตัวผ่านกฎ${warned ? ` · เตือน ${warned} (bun twin.ts skills)` : ""}`, `${skills.length} skill${skills.length === 1 ? "" : "s"} within the rules${warned ? ` · ${warned} warning${warned === 1 ? "" : "s"} (bun twin.ts skills)` : ""}`));
  return { blocks, lines };
}

const WINDOWS_TESTS = join(ROOT, "test/every-system.txt");
const WINDOWS_FLAGS = ["--timeout=60000", "--parallel=4"];
const testFiles = () => (process.platform === "win32" && existsSync(WINDOWS_TESTS) ? readFileSync(WINDOWS_TESTS, "utf8").split(/\r?\n/).filter(Boolean) : []);

async function bunTest(files: string[]): Promise<string | null> {
  if (process.env["TWIN_IN_GATE"]) return null;
  const child = Bun.spawn([process.execPath, "test", ...(files.length ? [...WINDOWS_FLAGS, ...files] : [])], { cwd: ROOT, stdout: "pipe", stderr: "pipe", env: childEnv({ TWIN_IN_GATE: "1" }) });
  const [out, err] = [await new Response(child.stdout).text(), await new Response(child.stderr).text()];
  await child.exited;
  if (child.exitCode === 0) return "";
  const fails = `${out}\n${err}`.split("\n").filter((l) => l.startsWith("(fail)")).slice(0, 3);
  return fails.length ? fails.join(" · ") : `exit ${child.exitCode}`;
}

const mean = (a: number[]) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
const fullRuns = (runs: Run[]) => `${runs.filter((r) => r.finished && r.score === 1).length}/${runs.length}`;
const trackedChanges = (...args: string[]) => git("diff", "--name-only", "-z", ...args, "--", ...ENTRIES.filter((e) => !owned(e))).split("\0").filter(Boolean);
const finished = (item: Item) => readRecord(item).runs.filter((r) => r.finished);

export async function check(again = false): Promise<Receipt & { cached: boolean }> {
  const begun = Date.now();
  const fail = (blocks: string[]) => ({ ok: false, seconds: Math.round((Date.now() - begun) / 1000), at: new Date().toISOString(), blocks, lines: [], trailer: [], cached: false });
  const loose = [...git("diff", "--name-only", "-z").split("\0"), ...git("ls-files", "--others", "--exclude-standard", "-z").split("\0")].filter(Boolean);
  if (loose.length) {
    const named = loose.slice(0, 8).join(", ");
    const more = loose.length - 8;
    return fail([
      tr(
        `gate ตรวจสิ่งที่จะ commit จากไฟล์บนดิสก์ จึงต้องไม่มีไฟล์ที่ยังไม่ได้ git add: ${named}${more > 0 ? ` และอีก ${more}` : ""} (git add หรือย้ายออกก่อน)`,
        `the gate checks the commit from the files on disk, so every file must be staged. Not staged: ${named}${more > 0 ? ` and ${more} more` : ""} (git add them or move them out first)`,
      ),
    ]);
  }
  const staged = trackedChanges("--cached", "HEAD");
  const yard = staged.filter((p) => YARDSTICK.some((e) => covers(e, p)));
  const triggers = staged.filter((p) => [...ENGINE, ...IDENTITY].some((e) => covers(e, p)));
  const ctx = context();
  const files = snapshot();
  const key = hash({ tree: git("write-tree").trim(), owned: ownedFiles([...ENTRIES, "profile/coverage.md", "profile/twin.json"]), ctx, lang: lang(), platform: process.platform });
  const cached = readJson(join(RECEIPTS, `${key}.json`), Receipt);
  if (cached && !again) return { ...cached, cached: true };
  const { blocks, lines } = staticChecks(ctx);
  if (yard.length && triggers.length) blocks.push(tr(`แก้เกณฑ์วัด (${yard.join(", ")}) พร้อมกับสิ่งที่มันวัด (${triggers.join(", ")}): แยก commit`, `the yardstick (${yard.join(", ")}) changed together with what it measures (${triggers.join(", ")}): make two commits`));
  if (blocks.length) return fail(blocks);
  const head = new Map(armsItems(snapshot("head"), ctx).map((i) => [i.id, i]));
  const fast = armsItems(files, ctx).filter((i) => FAST_ARMS.includes(i.id) && head.get(i.id)?.fp !== i.fp);
  const replay = replayItems(files, ctx);
  const needNow = fast.filter((i) => again || !finished(i).length);
  const needHead = fast.map((i) => head.get(i.id)).filter((i): i is Item => !!i && !finished(i).length);
  const busy = listRuns().filter((r) => r.status === "running").length;
  if (busy + needNow.length > loadProfile().maxRuns) return fail([tr(`ช่อง run เต็ม (${busy}/${loadProfile().maxRuns}) ตรวจ fixture ไม่ได้: รอ run ที่ทำอยู่จบแล้วรัน bun twin.ts eval อีกครั้ง`, `no room for more runs (${busy}/${loadProfile().maxRuns}), so the fixtures cannot be checked: wait for the current ones to finish, then run bun twin.ts eval again`)]);
  const needReplay = replay.filter((i) => again || !readRecord(i).runs.length);
  const gateArms = { via: "gate" as const, capMinutes: GATE_CAP_MINUTES };
  const tests = testFiles();
  const [test] = await Promise.all([
    bunTest(tests),
    runArms(needNow, { ...gateArms, reps: 1 }),
    needHead.length ? atHead((root) => runArms(needHead, { ...gateArms, reps: 1, root })) : null,
    runReplay(needReplay, 1, needReplay.length, "gate"),
  ]);
  if (test === null) lines.push(tr("bun test ข้าม (รันอยู่ใน bun test ของ gate ชั้นนอก)", "bun test skipped (already inside the bun test of an outer gate)"));
  else if (test) blocks.push(tr(`bun test ล้ม: ${test}`, `bun test failed: ${test}`));
  else if (tests.length) lines.push(tr(`bun test ผ่าน (${tests.length} ไฟล์ที่ใช้บน Windows)`, `bun test passed (the ${tests.length} files for Windows)`));
  else lines.push(tr("bun test ผ่าน", "bun test passed"));
  const retry = fast.filter((i) => !finished(i).length || (finished(head.get(i.id)!).every((r) => r.score === 1) && finished(head.get(i.id)!).length > 0 && finished(i).at(-1)!.score < 1));
  if (retry.length) await runArms(retry, { ...gateArms, reps: 1 });
  for (const i of fast) {
    const now = finished(i);
    const base = finished(head.get(i.id)!);
    const baseFull = base.length > 0 && base.every((r) => r.score === 1);
    const recent = now.slice(retry.includes(i) ? -2 : -1);
    if (!now.length) blocks.push(tr(`fixture ${tail(i.id)}: worker ไม่จบงาน 2 ครั้ง`, `fixture ${tail(i.id)}: the worker did not finish, twice`));
    else if (baseFull && recent.every((r) => r.score < 1)) {
      const share = Math.round(recent.at(-1)!.score * 100);
      blocks.push(tr(`fixture ${tail(i.id)}: hidden test ผ่าน ${share}% ตกจากที่ HEAD ผ่านครบ (${fullRuns(base)} รอบ) ซ้ำ ${recent.length} ครั้ง`, `fixture ${tail(i.id)}: ${share}% of the hidden tests pass, down from all of them at HEAD (${fullRuns(base)} rounds), seen ${recent.length} time${recent.length === 1 ? "" : "s"}`));
    } else if (now.at(-1)!.score === 1) lines.push(tr(`fixture ${tail(i.id)} ผ่านครบ`, `fixture ${tail(i.id)} passed in full`));
    else {
      const share = Math.round(now.at(-1)!.score * 100);
      const against = baseFull ? tr("รอบยืนยันผ่านครบ", "the run to confirm passed in full") : base.length ? tr("HEAD ก็ไม่ครบ", "HEAD does not pass in full either") : tr("HEAD วัดไม่ได้", "HEAD could not be measured");
      lines.push(tr(`fixture ${tail(i.id)} ผ่าน ${share}% (${against})`, `fixture ${tail(i.id)} passed ${share}% (${against})`));
    }
  }
  if (!fast.length) lines.push(tr("fixture ไม่ต้องรัน (ไฟล์ที่อ่านเหมือน HEAD)", "no fixture to run (the files they read are the same as HEAD)"));
  const latest = replay.map((i) => readRecord(i).runs.at(-1)).filter((r): r is Run => !!r);
  const judged = latest.filter((r) => r.finished);
  const late = latest.length - judged.length;
  const passed = `${judged.filter((r) => r.score === 1).length}/${judged.length}`;
  const info = latest.length ? [tr(`replay รอบเดียว ${passed}${late ? ` · ไม่ทันเวลา ${late}` : ""} (ข้อมูลเท่านั้น ไม่ใช้ตัดสิน)`, `replay, one round: ${passed}${late ? ` · ${late} ran out of time` : ""} (for information, not part of the verdict)`)] : [];
  const seconds = Math.round((Date.now() - begun) / 1000);
  if (blocks.length) return fail(blocks);
  const receipt: Receipt = {
    ok: true,
    seconds,
    at: new Date().toISOString(),
    blocks: [],
    lines: [...lines, ...info],
    trailer: [tr(`Eval-gate: ผ่าน ${seconds} วินาที · ${lines.join(" · ")}`, `Eval-gate: passed in ${seconds} second${seconds === 1 ? "" : "s"} · ${lines.join(" · ")}`), ...info.map((l) => `Eval-info: ${l}`)],
  };
  writeJson(join(RECEIPTS, `${key}.json`), receipt);
  return { ...receipt, cached: false };
}

export async function evalNow(args: string[]): Promise<string> {
  const bad = args.filter((a) => a !== "--again");
  if (bad.length) throw new Error(tr(`ไม่รู้จัก ${bad.join(" ")} · ใช้: eval [--again] · eval before · eval full`, `unknown option ${bad.join(" ")} · usage: eval [--again] · eval before · eval full`));
  const notice = gateNotice();
  const r = await check(args.includes("--again"));
  return [
    ...(notice ? [notice] : []),
    tr(
      `${r.ok ? "✅ gate ชั้นเร็วผ่าน" : "❌ gate ชั้นเร็วไม่ผ่าน"} · ${r.seconds} วินาที${r.cached ? " (ผลเดิม เนื้อหาไม่เปลี่ยน)" : ""}`,
      `${r.ok ? "✅ the fast gate passed" : "❌ the fast gate failed"} · ${r.seconds} second${r.seconds === 1 ? "" : "s"}${r.cached ? " (earlier result, nothing changed)" : ""}`,
    ),
    ...r.blocks.map((b) => `- ${b}`),
    ...r.lines.map((l) => `· ${l}`),
    r.ok ? tr("commit improve: ได้ (ราวกั้นไม่พัง ไม่ได้บอกว่าดีขึ้น)", "commit improve: yes (nothing guarded broke; this does not say it got better)") : tr("commit improve: ไม่ได้", "commit improve: no"),
  ].join("\n");
}

export async function before(): Promise<string> {
  const notice = gateNotice();
  const fast = armsItems(snapshot(), context()).filter((i) => FAST_ARMS.includes(i.id));
  const need = fast.filter((i) => finished(i).length < 2);
  await runArms(need, { reps: 2, via: "before" });
  return [...(notice ? [notice] : []), ...fast.map((i) => tr(`baseline ${tail(i.id)}: ผ่านครบ ${fullRuns(readRecord(i).runs)}${need.includes(i) ? "" : " (ผลเดิม ไฟล์ที่อ่านไม่เปลี่ยน)"}`, `baseline ${tail(i.id)}: passed in full ${fullRuns(readRecord(i).runs)}${need.includes(i) ? "" : " (earlier result, the files it reads did not change)"}`))].join("\n");
}

export async function gate(messageFile: string): Promise<string> {
  const message = readFileSync(messageFile, "utf8");
  const subject = message.split("\n")[0]?.trim() ?? "";
  if (!/^improve:/.test(subject)) return "";
  const r = await check();
  if (!r.ok) throw new Error([tr(`commit improve: ไม่ได้ (${r.seconds} วินาที)`, `commit improve: no (${r.seconds} second${r.seconds === 1 ? "" : "s"})`), ...r.blocks.map((b) => `- ${b}`)].join("\n"));
  writeFileSync(messageFile, withTrailer(message, r.trailer));
  return [...r.trailer, ...(await keptLine(subject))].join("\n");
}

async function keptLine(subject: string): Promise<string[]> {
  try {
    const kept = await keepVersion(subject);
    return kept ? [tr(`เก็บรุ่นของตัวตนแล้ว: ${kept} (bun twin.ts identity log)`, `kept this version of the identity: ${kept} (bun twin.ts identity log)`)] : [];
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return [tr(`⚠ เก็บรุ่นของตัวตนพร้อมเหตุผลไม่ได้ (${why}) commit ผ่านตามปกติ และรอบสำรองรายชั่วโมงจะเก็บให้`, `⚠ could not keep this version of the identity with its reason (${why}). The commit goes through, and the hourly backup will keep it`)];
  }
}

function withTrailer(message: string, trailer: string[]): string {
  const cut = message.search(SCISSORS);
  const body = cut < 0 ? message : message.slice(0, cut);
  const rest = cut < 0 ? "" : `\n${message.slice(cut)}`;
  const kept = body.split("\n").filter((l) => !/^Eval-[a-z]+: /.test(l)).join("\n");
  return `${kept.trimEnd()}\n\n${trailer.join("\n")}\n${rest}`;
}

export function compare(suite: string, before: Record<string, number[]>, after: Record<string, number[]>): Verdict {
  const ids = Object.keys(before).filter((id) => before[id]?.length && after[id]?.length);
  const b = (id: string) => mean(before[id]!);
  const a = (id: string) => mean(after[id]!);
  const pct = (x: number) => `${Math.round(100 * x)}%`;
  const totalB = ids.reduce((s, id) => s + b(id), 0);
  const totalA = ids.reduce((s, id) => s + a(id), 0);
  const lost = ids.filter((id) => b(id) === 1 && a(id) === 0);
  const worse = lost.length > 0 || totalA < totalB - TOLERANCE * ids.length;
  return {
    suite,
    before: pct(ids.length ? totalB / ids.length : 0),
    after: pct(ids.length ? totalA / ids.length : 0),
    worse,
    why: worse ? ids.filter((id) => a(id) < b(id)).map((id) => `${tail(id)} ${pct(b(id))} → ${pct(a(id))}${lost.includes(id) ? tr(" (ไม่ผ่านเลย)", " (never passed)") : ""}`) : [],
    compared: ids.length,
  };
}

const JudgeLine = /^(before|after): (\d+) points, ranked first (\d+) times$/;
type Pair = { item: Item; before: Run[]; after: Run[] };

async function judgeArms(pairs: Pair[]): Promise<{ before: number; after: number } | null> {
  const firsts = { before: 0, after: 0 };
  const byDir = new Map<string, Pair[]>();
  for (const p of pairs) byDir.set(dirname(p.item.id), [...(byDir.get(dirname(p.item.id)) ?? []), p]);
  for (const [dir, group] of byDir) {
    const stamp = `full-${Date.now()}`;
    const diffs = join(ROOT, "evals/results", `diffs-${stamp}`);
    mkdirSync(diffs, { recursive: true });
    const rows: { task: string; arm: string; rep: number; fixtures: string }[] = [];
    for (const { item, before, after } of group) {
      const task = tail(item.id);
      for (let rep = 1; rep <= Math.min(before.length, after.length); rep++) {
        const sides = [["before", before[rep - 1]!.diff], ["after", after[rep - 1]!.diff]] as const;
        if (sides.some(([, d]) => !d || !existsSync(join(ROOT, d)))) continue;
        for (const [arm, d] of sides) copyFileSync(join(ROOT, d!), join(diffs, `${task}-${arm}${rep}.diff`));
        rows.push({ task, arm: "before", rep, fixtures: dir }, { task, arm: "after", rep, fixtures: dir });
      }
    }
    if (!rows.length) continue;
    const file = join(ROOT, "evals/results", `arms-${stamp}.json`);
    writeFileSync(file, JSON.stringify(rows, null, 2));
    const child = Bun.spawn([process.execPath, "evals/judge.ts", file], { cwd: ROOT, stdout: "pipe", stderr: "inherit", env: childEnv() });
    const out = await new Response(child.stdout).text();
    await child.exited;
    for (const line of out.split("\n")) {
      const m = JudgeLine.exec(line.trim());
      if (m) firsts[m[1] === "before" ? "before" : "after"] += Number(m[3]);
    }
  }
  return firsts.before + firsts.after ? firsts : null;
}

export async function full(): Promise<string> {
  const begun = Date.now();
  const ctx = context();
  const files = snapshot();
  const items = [...armsItems(files, ctx), ...replayItems(files, ctx)];
  const fullRuns = (i: Item) => readRecord(i).runs.filter((r) => r.via === "full" && r.finished);
  const need = items.filter((i) => fullRuns(i).length < FULL_RUNS);
  await runArms(need.filter((i) => i.suite === "arms"), { reps: FULL_RUNS, via: "full", slots: Math.max(1, loadProfile().maxRuns - 1) });
  await runReplay(need.filter((i) => i.suite === "replay"), FULL_RUNS, 4, "full");
  const prev = readJson(join(FULL, "latest.json"), FullRun);
  const key = (i: Item) => `${i.suite}:${i.id}`;
  const incomplete = items.filter((i) => fullRuns(i).length < FULL_RUNS).map(key);
  const verdicts: Verdict[] = [];
  const pairs: Pair[] = [];
  for (const suite of ["arms", "replay"] as const) {
    const before: Record<string, number[]> = {};
    const after: Record<string, number[]> = {};
    for (const i of items.filter((x) => x.suite === suite && !incomplete.includes(key(x)))) {
      const old = prev?.items[key(i)];
      if (!old || old.fp === i.fp || old.yard !== i.yard) continue;
      const oldRuns = readRecord({ ...i, fp: old.fp }).runs.filter((r) => r.via === "full" && r.finished);
      if (!oldRuns.length) continue;
      before[i.id] = oldRuns.map((r) => r.score);
      after[i.id] = fullRuns(i).map((r) => r.score);
      if (suite === "arms") pairs.push({ item: i, before: oldRuns, after: fullRuns(i) });
    }
    const v = compare(suite, before, after);
    if (v.compared) verdicts.push(v);
  }
  const judged = pairs.length ? await judgeArms(pairs) : null;
  if (judged) {
    const total = judged.before + judged.after;
    const oldWins = judged.before / total >= JUDGE_OLD_WINS;
    verdicts.push({ suite: "judge", before: `${judged.before}/${total}`, after: `${judged.after}/${total}`, worse: oldWins, why: oldWins ? [tr(`judge เลือกโค้ดของเดิมเป็นอันดับหนึ่ง ${judged.before} จาก ${total} ครั้ง`, `the judge ranked the old code first ${judged.before} of ${total} time${total === 1 ? "" : "s"}`)] : [], compared: total });
  }
  const worse = verdicts.some((v) => v.worse);
  const seconds = Math.round((Date.now() - begun) / 1000);
  const lines = [
    ...verdicts.flatMap((v) => [
      tr(
        `${v.suite} ${v.before} → ${v.after} (${v.compared} ${v.suite === "judge" ? "ครั้ง" : "ข้อ"}) ${v.worse ? "แย่ลง" : "ไม่แย่ลง"}`,
        `${v.suite} ${v.before} → ${v.after} (${v.compared} ${v.suite === "judge" ? "rankings" : "compared"}) ${v.worse ? "worse" : "not worse"}`,
      ),
      ...v.why.map((w) => `  ${w}`),
    ]),
    ...(verdicts.length ? [] : [prev ? tr("ไม่มีข้อที่เปลี่ยนตั้งแต่ครั้งก่อน", "nothing changed since the last time") : tr("ครั้งแรก: เก็บเป็นฐานให้ครั้งหน้าเทียบ", "first time: kept as the base for the next one to compare with")]),
    ...(incomplete.length ? [tr(`วัดไม่ครบ: ${incomplete.join(", ")} (ครั้งหน้าวัดต่อ)`, `not fully measured: ${incomplete.join(", ")} (the next one carries on)`)] : []),
  ];
  const stamp = new Date().toISOString();
  const kept = (i: Item) => (incomplete.includes(key(i)) && prev?.items[key(i)] ? prev.items[key(i)]! : { fp: i.fp, yard: i.yard });
  const result: FullRun = { at: stamp, seconds, items: Object.fromEntries(items.map((i) => [key(i), kept(i)])), verdicts, worse, incomplete, lines };
  writeJson(join(FULL, `${stamp.replace(/[:.]/g, "-")}.json`), result);
  writeJson(join(FULL, "latest.json"), result);
  const minutes = Math.round(seconds / 60);
  return [tr(`eval ชุดเต็ม · ${minutes} นาที · วัดใหม่ ${need.length} ข้อ${worse ? " · แย่ลง ❌" : ""}`, `full eval · ${minutes} minute${minutes === 1 ? "" : "s"} · ${need.length} item${need.length === 1 ? "" : "s"} measured again${worse ? " · worse ❌" : ""}`), ...lines].join("\n");
}

const hookScript = (bun: string) => `#!/bin/sh
${MARK}
head -n 1 "$1" | grep -q '^improve:' || exit 0
exec "${bun}" "$(git rev-parse --show-toplevel)/twin.ts" eval gate "$1"
`;

function hookFile(): string | null {
  const r = Bun.spawnSync(["git", "-C", ROOT, "rev-parse", "--git-common-dir"]);
  return r.exitCode === 0 ? resolve(ROOT, r.stdout.toString().trim(), "hooks/commit-msg") : null;
}

const customHooksPath = () => Bun.spawnSync(["git", "-C", ROOT, "config", "--get", "core.hooksPath"]).stdout.toString().trim();

export function installGate(): string {
  const file = hookFile();
  if (!file) return tr(`${ROOT} ไม่ใช่ git repo: ไม่ได้ติดตั้ง eval gate ของ improve:`, `${ROOT} is not a git repo: no eval gate for improve:`);
  const custom = customHooksPath();
  const call = `"${process.execPath}" "${join(ROOT, "twin.ts")}" eval gate "$1"`;
  if (custom) return tr(`git ใช้ hook จาก ${custom} (core.hooksPath): ไม่ได้ติดตั้ง eval gate ของ improve: ให้ commit-msg ที่นั่นเรียก ${call} เมื่อบรรทัดแรกขึ้นต้นด้วย improve:`, `git uses hooks from ${custom} (core.hooksPath): no eval gate for improve: have commit-msg there call ${call} when the first line starts with improve:`);
  if (existsSync(file) && !readFileSync(file, "utf8").includes(MARK)) return tr(`มี commit-msg hook อื่นอยู่ที่ ${file}: ไม่ได้ติดตั้ง eval gate ของ improve:`, `another commit-msg hook is at ${file}: no eval gate for improve:`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, hookScript(process.execPath));
  chmodSync(file, 0o755);
  return tr(`eval gate ของ commit improve: ใน ${file}`, `eval gate for improve: commits in ${file}`);
}

export function removeGate(): boolean {
  const file = hookFile();
  if (!file || !existsSync(file) || !readFileSync(file, "utf8").includes(MARK)) return false;
  rmSync(file);
  return true;
}

function gateNotice(): string | null {
  const line = installGate();
  return line.startsWith("eval gate") ? null : `⚠ ${line}`;
}
