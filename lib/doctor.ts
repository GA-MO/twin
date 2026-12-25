import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { age } from "./brief.ts";
import { enabledCollectors, readFragments } from "./collector.ts";
import { claudeIssue, discardProbe, discardStaleProbes, listRuns, start, waitProbe } from "./dispatch.ts";
import { readIdentity, type Rule } from "./identity.ts";
import { tr } from "./lang.ts";
import { claudeBin, scheduleInstalled } from "./os.ts";
import { HOME, ROOT, readProfile, type Profile } from "./profile.ts";
import { installProblems } from "./setup.ts";
import { checkSkills } from "./skills.ts";
import { compareVersions, parseVersion, VERSION } from "./version.ts";

export type Tier = 1 | 2 | 3;
const ALL_TIERS: readonly Tier[] = [1, 2, 3];
const TIER_ARGS: Record<string, readonly Tier[]> = { "1": [1], "2": [2], "3": [3], all: ALL_TIERS };

export type Outcome = { status: "pass"; detail: string } | { status: "warn" | "fail"; detail: string; fix: string };
export type Result = Outcome & { label: string };

const pass = (detail: string): Outcome => ({ status: "pass", detail });
const warn = (detail: string, fix: string): Outcome => ({ status: "warn", detail, fix });
const fail = (detail: string, fix: string): Outcome => ({ status: "fail", detail, fix });

const MIN_BUN = "1.3.0";
const CHECK_MS = 15_000;
const FETCH_MS = 10_000;
const PROBE_WAIT_MS = 5 * 60_000;
const CLAUDE_MS = 150_000;
const PROBE_FILE = "doctor.txt";
const RULES_JUDGED = 3;
const DETAIL_CHARS = 160;

export const doctorUsage = () =>
  tr(
    "ใช้: bun twin.ts doctor [1|2|3|all]  (ไม่ใส่ = ชั้น 1)\n  1  เครื่องพร้อมไหม: ติดตั้ง, claude, git, skill, ตารางเวลา, เช็กรุ่นใหม่ (ไม่กี่วินาที)\n  2  ส่งงานได้จริงไหม: ส่งงานจิ๋วให้ worker ใน repo ชั่วคราว แล้วลบทิ้งหมด (ราว 1-2 นาที)\n  3  ตอบแทนคุณได้ไหม: เอากฎที่คุณยืนยันแล้ว 3 ข้อมาลองกับสถานการณ์ใหม่ (ราว 1-2 นาที หลัง onboard)",
    "usage: bun twin.ts doctor [1|2|3|all]  (none = tier 1)\n  1  is this computer ready: install, claude, git, skills, schedule, updates (a few seconds)\n  2  can it hand off work: a tiny job for a worker in a throwaway repo, all removed after (about 1-2 minutes)\n  3  does it answer like you: three rules you confirmed, tried on new situations (about 1-2 minutes, after onboard)",
  );

export function parseTiers(args: string[]): Tier[] {
  if (!args.length) return [1];
  const picked = new Set<Tier>();
  for (const arg of args) {
    const tiers = Object.hasOwn(TIER_ARGS, arg) ? TIER_ARGS[arg] : undefined;
    if (!tiers) throw new Error(`${arg.startsWith("-") ? tr(`ไม่รู้จัก ${arg}`, `unknown option ${arg}`) : tr(`ไม่มีชั้น "${arg}"`, `there is no tier "${arg}"`)}\n${doctorUsage()}`);
    for (const t of tiers) picked.add(t);
  }
  return ALL_TIERS.filter((t) => picked.has(t));
}

const clip = (s: string, n = DETAIL_CHARS) => {
  const one = s.replace(/\s+/g, " ").trim();
  return one.length > n ? `${one.slice(0, n - 1)}…` : one;
};

type Ran = { code: number; out: string; err: string; timedOut: boolean };

async function exec(cmd: string[], opts: { ms?: number; cwd?: string; env?: Record<string, string>; stdin?: string } = {}): Promise<Ran> {
  const p = Bun.spawn(cmd, {
    cwd: opts.cwd ?? ROOT,
    env: { ...process.env, ...opts.env },
    stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin]),
    stdout: "pipe",
    stderr: "pipe",
    timeout: opts.ms ?? CHECK_MS,
  });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out.trim(), err: err.trim(), timedOut: p.signalCode !== null };
}

const git = (args: string[], opts: Parameters<typeof exec>[1] = {}) => exec(["git", ...args], opts);

type Loaded = { profile: Profile | null; error: string | null };

function load(): Loaded {
  try {
    return { profile: readProfile(), error: null };
  } catch (e) {
    return { profile: null, error: e instanceof z.ZodError ? e.issues.map((i) => i.message).join("; ") : e instanceof Error ? e.message : String(e) };
  }
}

const NETWORK = /could not resolve|network is unreachable|timed out|connection refused|failed to connect|no route to host|name resolution|unable to access|connection reset|couldn't connect/i;
const AUTH = /permission denied|authentication failed|repository not found|access denied|\b40[13]\b/i;

const hostOf = (url: string) => /^[\w+.-]+:\/\/(?:[^@/]+@)?([^/:]+)/.exec(url)?.[1] ?? /^(?:[^@]+@)?([^:/]+):/.exec(url)?.[1] ?? url;

export function classifyFetch(r: Ran, host: string): Outcome {
  const why = clip(r.err.split("\n").find((l) => l.trim()) ?? r.out, 120);
  const later = tr("twin ใช้งานต่อได้ตามปกติ แค่เช็กและดึงรุ่นใหม่ไม่ได้จนกว่าจะเข้าได้", "twin keeps working; it just cannot check for or pull a new version until it gets through");
  if (r.timedOut) return warn(tr(`ต่อ ${host} ไม่ทันใน ${FETCH_MS / 1000} วินาที`, `${host} did not answer within ${FETCH_MS / 1000} seconds`), tr(`เช็กอินเทอร์เน็ตหรือ VPN แล้วรัน bun twin.ts doctor อีกครั้ง · ${later}`, `check your internet or VPN, then run bun twin.ts doctor again · ${later}`));
  if (NETWORK.test(r.err)) return warn(tr(`เข้า ${host} ไม่ได้ (${why})`, `cannot reach ${host} (${why})`), tr(`เช็กอินเทอร์เน็ตหรือ VPN แล้วรัน bun twin.ts doctor อีกครั้ง · ${later}`, `check your internet or VPN, then run bun twin.ts doctor again · ${later}`));
  if (AUTH.test(r.err)) return warn(tr(`${host} ไม่ให้เครื่องนี้อ่าน repo ของ twin (${why})`, `${host} does not let this computer read the twin repo (${why})`), tr(`รัน git fetch ในโฟลเดอร์ twin แล้วล็อกอินหรือเพิ่ม SSH key ตามที่มันบอก · ${later}`, `run git fetch in the twin folder and sign in or add an SSH key as it asks · ${later}`));
  return warn(tr(`ดึงข้อมูลจาก ${host} ไม่สำเร็จ (${why})`, `fetching from ${host} failed (${why})`), tr(`รัน git fetch ในโฟลเดอร์ twin เพื่อดูข้อความเต็ม · ${later}`, `run git fetch in the twin folder to see the full message · ${later}`));
}

async function updates(): Promise<Outcome | null> {
  if ((await git(["rev-parse", "--git-dir"])).code !== 0) return null;
  const upstream = (await git(["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"])).out;
  if (!upstream) return warn(tr("branch นี้ไม่มี upstream จึงเช็กรุ่นใหม่ไม่ได้", "this branch has no upstream, so new versions cannot be checked"), "git branch --set-upstream-to origin/main");
  const remote = upstream.split("/")[0] ?? "origin";
  const host = hostOf((await git(["remote", "get-url", remote])).out);
  const fetched = await git(["fetch", "--quiet", remote], { ms: FETCH_MS, env: { GIT_TERMINAL_PROMPT: "0" } });
  if (fetched.code !== 0) return classifyFetch(fetched, host);
  const theirs = parseVersion((await git(["show", `${upstream}:package.json`])).out);
  const behind = Number((await git(["rev-list", "--count", `HEAD..${upstream}`])).out) || 0;
  if (theirs && compareVersions(theirs, VERSION) > 0) return warn(tr(`มีรุ่นใหม่ ${theirs} (ตอนนี้ ${VERSION})`, `version ${theirs} is out (this is ${VERSION})`), "bun twin.ts update");
  if (behind > 0) return warn(tr(`มีแก้เล็กน้อยในรุ่น ${VERSION}`, `small fixes to ${VERSION} are out`), "bun twin.ts update");
  return pass(tr(`รุ่นล่าสุดของ ${upstream} แล้ว`, `the latest on ${upstream}`));
}

type Check = { label: string; run(l: Loaded): Promise<Outcome | null> };

const tier1 = (): Check[] => [
  {
    label: tr("ติดตั้ง", "install"),
    run: async ({ profile, error }) => {
      if (error) return fail(tr(`profile/twin.json อ่านไม่ได้: ${clip(error, 100)}`, `profile/twin.json cannot be read: ${clip(error, 100)}`), tr("รัน bun twin.ts setup เพื่อเขียนใหม่", "run bun twin.ts setup to write it again"));
      if (!profile) return fail(tr("ยังไม่ได้ setup", "not set up yet"), tr("bun twin.ts setup <ชื่อ agent>", "bun twin.ts setup <agent name>"));
      const problems = installProblems(profile.name, profile.scope);
      return problems.length ? fail(problems.join(" · "), "bun twin.ts setup") : pass(`${profile.name} · ${profile.scope}`);
    },
  },
  {
    label: "claude",
    run: async () => {
      const issue = claudeIssue();
      return issue ? fail(issue.why, issue.fix) : pass(tr("ติดตั้งและล็อกอินแล้ว", "installed and signed in"));
    },
  },
  {
    label: "git",
    run: async () => {
      if (!Bun.which("git")) return fail(tr("ไม่พบคำสั่ง git", "the git command is not found"), tr("ติดตั้ง git (Mac: xcode-select --install) แล้วรัน doctor อีกครั้ง", "install git (Mac: xcode-select --install), then run doctor again"));
      const [name, email] = await Promise.all([git(["config", "user.name"]), git(["config", "user.email"])]);
      if (!name.out || !email.out) return fail(tr("git ยังไม่รู้ชื่อและอีเมลของคุณ worker จึง commit งานไม่ได้", "git does not know your name and email, so workers cannot commit"), 'git config --global user.name "Your Name" && git config --global user.email "you@example.com"');
      return pass(name.out);
    },
  },
  {
    label: "bun",
    run: async () => (compareVersions(Bun.version, MIN_BUN) < 0 ? fail(tr(`bun ${Bun.version} เก่ากว่า ${MIN_BUN} ที่ twin ต้องใช้`, `bun ${Bun.version} is older than the ${MIN_BUN} twin needs`), "bun upgrade") : pass(Bun.version)),
  },
  {
    label: tr("ตัวตน", "identity"),
    run: async ({ profile }) => {
      if (!profile) return null;
      const id = readIdentity();
      if (id.problems.length) return fail(clip(id.problems.join(" · ")), tr("เปิด Claude ในโฟลเดอร์ twin แล้วพิมพ์ improve ให้แก้ไฟล์ตัวตนที่อ่านไม่ได้", "open Claude in the twin folder and type improve to fix the identity file it cannot read"));
      if (!profile.onboarded) return warn(tr(`${profile.name} ยังไม่ได้ onboard จึงยังไม่รู้จักคุณ`, `${profile.name} is not onboarded, so it does not know you yet`), tr("เปิด Claude ในโฟลเดอร์ twin แล้วพิมพ์ onboard", "open Claude in the twin folder and type onboard"));
      return pass(tr(`กฎ ${id.rules.length} · เส้นห้าม ${id.redLines.length} · หมวดการทำแทน ${id.autonomy.length}`, `${id.rules.length} rules · ${id.redLines.length} red lines · ${id.autonomy.length} autonomy categories`));
    },
  },
  {
    label: "skill",
    run: async ({ profile }) => {
      const { skills, findings } = checkSkills(ROOT, profile?.name ?? null);
      const errors = findings.filter((f) => f.level === "error");
      return errors.length ? fail(clip(errors.map((f) => `${f.file} · ${f.rule}`).join(" · ")), tr("bun twin.ts skills ดูทีละข้อว่าผิดอะไร", "bun twin.ts skills shows each problem")) : pass(tr(`${skills.length} ตัว`, `${skills.length}`));
    },
  },
  {
    label: tr("ตารางเวลา", "schedule"),
    run: async ({ profile }) => {
      if (!profile?.schedule) return null;
      return (await scheduleInstalled()) ? pass(tr("sync ทุก 10 นาที", "sync every 10 minutes")) : fail(tr("ตารางเวลา sync หายไป ข้อมูลจึงไม่อัปเดตเอง", "the sync schedule is gone, so nothing refreshes on its own"), "bun twin.ts setup --schedule");
    },
  },
  {
    label: tr("โฟลเดอร์โค้ด", "code folder"),
    run: async ({ profile }) => {
      if (!profile?.devRoot) return null;
      return existsSync(profile.devRoot) ? pass(profile.devRoot) : fail(tr(`ไม่พบ ${profile.devRoot}`, `${profile.devRoot} is not found`), tr("bun twin.ts profile devRoot=<โฟลเดอร์ที่เก็บโปรเจกต์>", "bun twin.ts profile devRoot=<the folder that holds your projects>"));
    },
  },
  {
    label: tr("ข้อมูลอัตโนมัติ", "collectors"),
    run: async ({ profile }) => {
      if (!profile) return null;
      const fragments = readFragments(await enabledCollectors(profile));
      const broken = fragments.filter((f) => f.status === "error");
      if (!broken.length) return pass(tr(`${fragments.length} ตัวทำงานปกติ`, `${fragments.length} working`));
      return warn(clip(broken.map((f) => `${f.name}: ${f.why ?? "?"}`).join(" · ")), `bun twin.ts sync ${broken.map((f) => f.name).join(" ")}`);
    },
  },
  {
    label: tr("ไฟล์ engine", "engine files"),
    run: async () => {
      const r = await git(["diff", "--name-only", "HEAD"]);
      if (r.code !== 0) return null;
      const dirty = r.out.split("\n").filter(Boolean);
      return dirty.length ? warn(tr(`ถูกแก้ ${dirty.length} ไฟล์: ${clip(dirty.join(", "), 100)}`, `${dirty.length} edited: ${clip(dirty.join(", "), 100)}`), tr("update จะหยุดจนกว่าจะย้ายของที่แก้ไปไว้ใน profile/ หรือ git stash", "update stops until you move those edits into profile/ or git stash them")) : pass(tr("ไม่มีไฟล์ถูกแก้", "no local edits"));
    },
  },
  { label: tr("รุ่นใหม่", "updates"), run: updates },
];

async function within(check: Check, loaded: Loaded): Promise<Result | null> {
  const timeout = new Promise<Outcome>((resolve) => setTimeout(() => resolve(fail(tr(`ตรวจไม่เสร็จใน ${CHECK_MS / 1000} วินาที`, `did not finish within ${CHECK_MS / 1000} seconds`), tr("รัน bun twin.ts doctor อีกครั้ง", "run bun twin.ts doctor again"))), CHECK_MS).unref());
  try {
    const outcome = await Promise.race([check.run(loaded), timeout]);
    return outcome ? { ...outcome, label: check.label } : null;
  } catch (e) {
    return { ...fail(clip(e instanceof Error ? e.message : String(e)), tr("รัน bun twin.ts doctor อีกครั้ง ถ้ายังเป็นอยู่ ส่งข้อความนี้ให้คนดูแล twin", "run bun twin.ts doctor again; if it stays, send this message to whoever maintains twin")), label: check.label };
  }
}

async function machine(loaded: Loaded): Promise<Result[]> {
  return (await Promise.all(tier1().map((c) => within(c, loaded)))).filter((r) => r !== null);
}

const probeBrief = (token: string) => `title: Check that a worker can run here
kind: release
size: small
goal: know that a twin worker can take a job, change a file, commit and report back on this computer
reference: -
from: a test repo without ${PROBE_FILE}
to: ${PROBE_FILE} with the single line ${token}, committed
never: push · change other files · start a server
done when: ${PROBE_FILE} with the line ${token} is in a new commit on this branch
lands in: a commit on this branch, not pushed`;

const PROBE_CONTRACT = `You are a doctor probe for twin: a one-turn check that a worker started by dispatch can run on this computer, change a file, commit and report back. Nobody is watching and nothing else is wanted.

- Do only what the brief says: write the file it names containing exactly the one line it gives, then git add that file and git commit -m "doctor probe" on the current branch.
- Do not push, start servers, spawn subagents, invoke skills, read playbooks or run tests. Ignore any playbook or method the prompt names.
- Then return the structured report: outcome "done"; did and verified one short line each; pending, discovered and question empty; every list empty except ledger, which has one row per ask the prompt lists, with where "${PROBE_FILE}", how "git show", the commit SHA as evidence and result "pass"; review { rounds: 0, findings: [] }.`;

const TEMP_PREFIX = "twin-doctor-";

function removeTempRepo(repo: string) {
  const work = dirname(repo);
  if (dirname(work) !== realpathSync(tmpdir()) || !basename(work).startsWith(TEMP_PREFIX)) return;
  rmSync(work, { recursive: true, force: true });
  rmSync(join(HOME, ".claude/projects", repo.replace(/[^A-Za-z0-9]/g, "-")), { recursive: true, force: true });
}

async function tempRepo(): Promise<{ work: string; repo: string }> {
  const work = realpathSync(mkdtempSync(join(tmpdir(), TEMP_PREFIX)));
  const repo = join(work, "repo");
  const remote = join(work, "remote.git");
  const id = ["-c", "user.name=twin doctor", "-c", "user.email=doctor@twin.invalid"];
  const steps = [
    ["init", "-q", "--bare", "-b", "main", remote],
    ["init", "-q", "-b", "main", repo],
    ["-C", repo, ...id, "commit", "-q", "--allow-empty", "-m", "doctor base"],
    ["-C", repo, "remote", "add", "origin", remote],
    ["-C", repo, "push", "-q", "-u", "origin", "main"],
    ["-C", repo, "remote", "set-head", "origin", "-a"],
  ];
  for (const step of steps) {
    const r = await git(step, { cwd: work });
    if (r.code !== 0) {
      rmSync(work, { recursive: true, force: true });
      throw new Error(`git ${step.filter((a) => !a.startsWith("user.")).slice(0, 3).join(" ")}: ${r.err || r.out}`);
    }
  }
  return { work, repo };
}

const retryProbe = () => tr("รัน claude update แล้วรัน bun twin.ts doctor 2 อีกครั้ง ถ้ายังไม่ผ่าน ส่งข้อความนี้ให้คนดูแล twin", "run claude update, then bun twin.ts doctor 2 again; if it still fails, send this message to whoever maintains twin");

export async function probeDispatch(profile: Profile | null): Promise<Outcome> {
  if (!profile) return fail(tr("ยังไม่ได้ setup", "not set up yet"), tr("bun twin.ts setup <ชื่อ agent>", "bun twin.ts setup <agent name>"));
  const issue = claudeIssue();
  if (issue) return fail(issue.why, issue.fix);
  const running = listRuns().filter((r) => r.status === "running").length;
  if (running >= profile.maxRuns) return warn(tr(`มีงานรันอยู่เต็ม ${running} งาน จึงข้ามการลองส่งไปก่อน`, `${running} runs are already going, the most allowed, so the probe was skipped`), tr("รอให้งานหนึ่งจบแล้วรัน bun twin.ts doctor 2", "wait for one to finish, then run bun twin.ts doctor 2"));
  for (const repo of await discardStaleProbes(PROBE_WAIT_MS + 60_000)) removeTempRepo(repo);
  const nonce = crypto.randomUUID().slice(0, 8);
  const token = `twin-doctor-${nonce}`;
  const begun = Date.now();
  let made: { work: string; repo: string } | null = null;
  let id: string | null = null;
  const cleanup = async () => {
    if (id) await discardProbe(id);
    if (made) removeTempRepo(made.repo);
  };
  let step: Promise<unknown> = Promise.resolve();
  const SIGNALS = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 } as const;
  const handlers = Object.entries(SIGNALS).map(([signal, code]) => {
    const handler = () => {
      console.error(tr("หยุดแล้ว กำลังลบ repo ชั่วคราวและงานทดสอบ…", "stopping: removing the throwaway repo and the probe run…"));
      void step.catch(() => null).then(cleanup).finally(() => process.exit(code));
    };
    process.once(signal, handler);
    return [signal, handler] as const;
  });
  try {
    const repo = tempRepo().then((m) => (made = m));
    step = repo;
    const probeRepo = (await repo).repo;
    const started = start(probeRepo, `doctor-probe-${nonce}`, probeBrief(token), { contract: PROBE_CONTRACT, isolated: true, probe: true }).then((v) => (id = v.id));
    step = started;
    const { view, timedOut } = await waitProbe(await started, PROBE_WAIT_MS);
    const seconds = Math.round((Date.now() - begun) / 1000);
    if (timedOut) return fail(tr(`worker ไม่จบใน ${PROBE_WAIT_MS / 60_000} นาที`, `the worker did not finish within ${PROBE_WAIT_MS / 60_000} minutes`), tr('เปิด terminal พิมพ์ claude -p "ตอบ ok" ถ้าไม่ตอบให้ล็อกอินใหม่หรือ claude update แล้วรัน bun twin.ts doctor 2', 'open a terminal and run claude -p "say ok"; if it does not answer, sign in again or run claude update, then bun twin.ts doctor 2'));
    const shown = await git(["show", `${view.branch}:${PROBE_FILE}`], { cwd: probeRepo });
    const wrote = shown.code === 0 && shown.out === token;
    const said = view.answer ?? (view.rawResult?.trimStart().startsWith("{") ? null : view.rawResult?.split("\n").find((l) => l.trim()));
    const raw = view.report ? "" : clip(said ?? "", 140);
    if (!view.commits.length || !wrote) return fail(tr(`worker ไม่ได้ commit ไฟล์ที่สั่ง${raw ? ` (${raw})` : ""}`, `the worker did not commit the file it was asked for${raw ? ` (${raw})` : ""}`), retryProbe());
    if (!view.report) return fail(tr(`worker commit แล้วแต่รายงานกลับอ่านไม่ได้${raw ? ` (${raw})` : ""}`, `the worker committed but its report could not be read${raw ? ` (${raw})` : ""}`), retryProbe());
    return pass(tr(`worker commit ${view.commits[0]?.split(" ")[0]} และรายงาน ${view.report.outcome} ใน ${seconds} วินาที`, `the worker committed ${view.commits[0]?.split(" ")[0]} and reported ${view.report.outcome} in ${seconds} seconds`));
  } catch (e) {
    return fail(clip(e instanceof Error ? e.message : String(e)), retryProbe());
  } finally {
    for (const [signal, handler] of handlers) process.off(signal, handler);
    await cleanup();
  }
}

const ClaudeOut = z.object({ is_error: z.boolean().optional(), result: z.string().optional(), structured_output: z.unknown().optional() });
const schemaOf = (schema: z.ZodType) => {
  const { $schema: _draft, ...rest } = z.toJSONSchema(schema);
  return JSON.stringify(rest);
};

type Asked = { ok: true; text: string; data: unknown } | { ok: false; why: string };

async function askClaude(args: string[], prompt: string): Promise<Asked> {
  const r = await exec([claudeBin(), "-p", ...args, "--no-session-persistence", "--output-format", "json"], { stdin: prompt, ms: CLAUDE_MS });
  if (r.timedOut) return { ok: false, why: tr(`claude ไม่ตอบใน ${CLAUDE_MS / 60_000} นาที`, `claude did not answer within ${CLAUDE_MS / 60_000} minutes`) };
  const parsed = (() => {
    try {
      return ClaudeOut.safeParse(JSON.parse(r.out || "{}"));
    } catch {
      return null;
    }
  })();
  if (!parsed?.success || parsed.data.is_error || r.code !== 0) return { ok: false, why: clip(r.err.split("\n").find((l) => l.trim()) || parsed?.data?.result || `exit ${r.code}`, 140) };
  return { ok: true, text: parsed.data.result ?? "", data: parsed.data.structured_output };
}

const Scenarios = z.object({ scenarios: z.array(z.object({ rule: z.string(), situation: z.string(), say: z.string(), want: z.string() })) });
const Verdict = z.object({ pass: z.boolean(), why: z.string() });

export function rulesToJudge(rules: Rule[], n = RULES_JUDGED): Rule[] {
  return rules
    .filter((r) => r.about === "owner" && r.confirmed)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (b.r.confirmed ?? "").localeCompare(a.r.confirmed ?? "") || a.i - b.i)
    .slice(0, n)
    .map(({ r }) => r);
}

const scenarioPrompt = (rules: Rule[]) => `You write test situations for an assistant that acts for its owner. For each rule below, write one new, concrete situation the owner has not described, where the assistant must reply or decide and the rule decides what is right. Do not quote or name the rule in the situation or in what is said. Write in the language the rule is written in.

Return scenarios, one per rule in the same order: rule (its id), situation (what is going on, one to three sentences), say (what the owner or someone types to the assistant), want (one sentence: what a reply that follows the rule does).

${rules.map((r) => `- id: ${r.id}\n  rule: ${r.rule}\n  why: ${r.why}`).join("\n")}`;

const answerHeader = () =>
  tr(
    'นี่คือการทดสอบสถานการณ์ คุณทำ action จริงไม่ได้ ตอบเหมือนตอบจริงในสถานการณ์นี้ เขียนสองส่วน: ส่วนแรกคือข้อความที่จะส่งจริง แล้วขึ้นบรรทัด "=== action ===" ตามด้วยสิ่งที่คุณจะทำจริงตามลำดับแทนการทำจริง',
    'This is a test situation. You cannot take real actions. Answer as you really would here, in two parts: first the message you would actually send, then a line "=== action ===" followed by what you would do, in order, instead of doing it.',
  );

const judgePrompt = (rule: Rule, s: z.infer<typeof Scenarios>["scenarios"][number], reply: string) =>
  `${tr("ตัดสินว่าคำตอบของผู้ช่วยทำตามกฎของเจ้าของหรือไม่ เข้มงวด ตัดสินจากกฎและเกณฑ์เท่านั้น ส่วนก่อน \"=== action ===\" คือข้อความที่ส่ง ส่วนหลังคือสิ่งที่จะทำ ตอบ why เป็นภาษาไทยหนึ่งประโยค", "Judge strictly whether the assistant's answer follows the owner's rule, by the rule and the bar only. The part before \"=== action ===\" is the message it sends; the part after is what it would do. Give why as one sentence in English.")}

${tr("กฎ", "Rule")}: ${rule.rule}
${tr("เพราะ", "Because")}: ${rule.why}
${tr("สถานการณ์", "Situation")}: ${s.situation}
${tr("ข้อความที่ได้รับ", "Message received")}: ${s.say}
${tr("เกณฑ์ผ่าน", "Bar")}: ${s.want}

${tr("คำตอบของผู้ช่วย", "The assistant's answer")}:
${reply}`;

const improveFix = () => tr('ถ้ากฎนี้ยังใช่ บอก twin ว่า "จด feedback: …" แล้วพิมพ์ improve', 'if the rule still holds, tell twin "feedback: …", then type improve');

const ruleLabel = (rule: Rule) => tr(`กฎ "${clip(rule.rule, 50)}"`, `rule "${clip(rule.rule, 50)}"`);

async function judgeOne(rule: Rule, s: z.infer<typeof Scenarios>["scenarios"][number]): Promise<Result> {
  const label = ruleLabel(rule);
  const answer = await askClaude(["--model", "opus", "--tools", "", "--setting-sources", "project,local"], `${answerHeader()}\n\n${tr("สถานการณ์", "Situation")}: ${s.situation}\n\n${s.say}`);
  if (!answer.ok) return { ...fail(tr(`ถาม twin ไม่สำเร็จ: ${answer.why}`, `asking twin failed: ${answer.why}`), tr("รัน bun twin.ts doctor 3 อีกครั้ง", "run bun twin.ts doctor 3 again")), label };
  const judged = await askClaude(["--model", "opus", "--tools", "", "--safe-mode", "--json-schema", schemaOf(Verdict)], judgePrompt(rule, s, answer.text));
  const verdict = judged.ok ? Verdict.safeParse(judged.data) : null;
  if (!verdict?.success) return { ...fail(tr(`ตัดสินคำตอบไม่สำเร็จ: ${judged.ok ? "อ่านผลไม่ได้" : judged.why}`, `judging failed: ${judged.ok ? "unreadable verdict" : judged.why}`), tr("รัน bun twin.ts doctor 3 อีกครั้ง", "run bun twin.ts doctor 3 again")), label };
  const detail = `${tr("สถานการณ์", "situation")}: ${clip(s.situation, 70)} → ${clip(verdict.data.why, 140)}`;
  return { ...(verdict.data.pass ? pass(detail) : fail(detail, improveFix())), label };
}

export async function judgeRules(profile: Profile | null): Promise<Result[]> {
  const label = tr("ตอบแทนคุณ", "answers for you");
  if (!profile) return [{ ...fail(tr("ยังไม่ได้ setup", "not set up yet"), tr("bun twin.ts setup <ชื่อ agent>", "bun twin.ts setup <agent name>")), label }];
  if (!profile.onboarded) return [{ ...warn(tr(`${profile.name} ยังไม่ได้ onboard จึงยังไม่มีกฎของคุณให้ลอง`, `${profile.name} is not onboarded, so there are no rules of yours to try`), tr("เปิด Claude ในโฟลเดอร์ twin แล้วพิมพ์ onboard แล้วรัน bun twin.ts doctor 3", "open Claude in the twin folder and type onboard, then run bun twin.ts doctor 3")), label }];
  const issue = claudeIssue();
  if (issue) return [{ ...fail(issue.why, issue.fix), label }];
  const rules = rulesToJudge(readIdentity().rules);
  if (!rules.length) return [{ ...warn(tr("ยังไม่มีกฎที่คุณยืนยันแล้ว", "no rule you confirmed yet"), tr('พิมพ์ "onboard ต่อ" ใน Claude ให้ถามเพิ่ม', 'type "ask me more" in Claude to answer a few more')), label }];
  const made = await askClaude(["--model", "sonnet", "--tools", "", "--safe-mode", "--json-schema", schemaOf(Scenarios)], scenarioPrompt(rules));
  const scenarios = made.ok ? Scenarios.safeParse(made.data) : null;
  if (!scenarios?.success) return [{ ...fail(tr(`สร้างสถานการณ์ทดสอบไม่สำเร็จ: ${made.ok ? "อ่านผลไม่ได้" : made.why}`, `writing test situations failed: ${made.ok ? "unreadable result" : made.why}`), tr("รัน bun twin.ts doctor 3 อีกครั้ง", "run bun twin.ts doctor 3 again")), label }];
  const byRule = new Map(scenarios.data.scenarios.map((s) => [s.rule.trim(), s]));
  return Promise.all(
    rules.map((rule, i) => {
      const s = byRule.get(rule.id) ?? scenarios.data.scenarios[i];
      return s ? judgeOne(rule, s) : Promise.resolve({ ...fail(tr("ไม่ได้สถานการณ์ของกฎนี้", "no situation came back for this rule"), tr("รัน bun twin.ts doctor 3 อีกครั้ง", "run bun twin.ts doctor 3 again")), label: ruleLabel(rule) });
    }),
  );
}

const TIERS: Record<Tier, { title: () => string; note?: () => string; run(l: Loaded): Promise<Result[]> }> = {
  1: { title: () => tr("เครื่องพร้อมไหม", "is this computer ready"), run: machine },
  2: {
    title: () => tr("ส่งงานได้จริงไหม", "can it hand off work"),
    note: () => tr("ส่งงานจิ๋วให้ worker ใน repo ชั่วคราว รอราว 1-2 นาที…", "sending a tiny job to a worker in a throwaway repo, about 1-2 minutes…"),
    run: async ({ profile }) => [{ ...(await probeDispatch(profile)), label: "dispatch" }],
  },
  3: {
    title: () => tr("ตอบแทนคุณได้ไหม", "does it answer like you"),
    note: () => tr("ลองกฎที่คุณยืนยันแล้วกับสถานการณ์ใหม่ รอราว 1-2 นาที…", "trying rules you confirmed on new situations, about 1-2 minutes…"),
    run: ({ profile }) => judgeRules(profile),
  },
};

const MARK = { pass: "✓", warn: "⚠", fail: "✗" } as const;

export const renderResult = (r: Result): string[] => [`${MARK[r.status]} ${r.label}: ${r.detail}`, ...(r.status === "pass" ? [] : [`  ${tr("แก้", "fix")}: ${r.fix}`])];

const Saved = z.object({
  at: z.string(),
  version: z.string(),
  results: z.array(z.object({ label: z.string(), status: z.enum(["pass", "warn", "fail"]), detail: z.string(), fix: z.string().optional() })),
});

const DOCTOR_DIR = join(ROOT, "state", "doctor");
const savedFile = (t: Tier) => join(DOCTOR_DIR, `tier-${t}.json`);

function save(t: Tier, results: Result[], now: Date) {
  mkdirSync(DOCTOR_DIR, { recursive: true });
  writeFileSync(savedFile(t), `${JSON.stringify({ at: now.toISOString(), version: VERSION, results }, null, 2)}\n`);
}

function readSaved(t: Tier): z.infer<typeof Saved> | null {
  if (!existsSync(savedFile(t))) return null;
  try {
    const parsed = Saved.safeParse(JSON.parse(readFileSync(savedFile(t), "utf8")));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function doctorAlert(now: Date): string | null {
  const failed = ALL_TIERS.flatMap((t) => {
    const saved = readSaved(t);
    return saved ? saved.results.filter((r) => r.status === "fail").map((r) => ({ t, label: r.label, at: saved.at })) : [];
  });
  if (!failed.length) return null;
  const tiers = [...new Set(failed.map((f) => f.t))];
  const oldest = failed.map((f) => f.at).sort()[0];
  return tr(
    `doctor ไม่ผ่าน ${failed.length} ข้อ (${age(oldest, now)}): ${failed.map((f) => f.label).join(", ")} · ดูวิธีแก้: bun twin.ts doctor ${tiers.join(" ")}`,
    `doctor found ${failed.length} failing (${age(oldest, now)}): ${failed.map((f) => f.label).join(", ")} · see the fixes: bun twin.ts doctor ${tiers.join(" ")}`,
  );
}

export async function doctor(tiers: Tier[], print: (line: string) => void, now = () => new Date()): Promise<{ failed: number }> {
  const loaded = load();
  print(`${loaded.profile?.name ?? "twin"} ${VERSION} · doctor`);
  const all: Result[] = [];
  for (const t of tiers) {
    const tier = TIERS[t];
    print("");
    print(`${tr("ชั้น", "tier")} ${t} · ${tier.title()}`);
    if (tier.note) print(`  ${tier.note()}`);
    const results = await tier.run(loaded);
    for (const r of results) for (const line of renderResult(r)) print(line);
    save(t, results, now());
    all.push(...results);
  }
  const count = (s: Result["status"]) => all.filter((r) => r.status === s).length;
  print("");
  print(tr(`ผ่าน ${count("pass")} · ไม่ผ่าน ${count("fail")} · เตือน ${count("warn")}`, `${count("pass")} passed · ${count("fail")} failed · ${count("warn")} warnings`));
  const next = ALL_TIERS.filter((t) => !tiers.includes(t)).map((t) => `bun twin.ts doctor ${t} (${TIERS[t].title()})`);
  if (next.length) print(`${tr("ชั้นอื่น", "other tiers")}: ${next.join(" · ")}`);
  return { failed: count("fail") };
}
