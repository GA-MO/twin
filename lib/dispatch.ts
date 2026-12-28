import { $ } from "bun";
import { spawn } from "node:child_process";
import { chmodSync, closeSync, copyFileSync, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join } from "node:path";
import { z } from "zod";
import { Ask, askId, askList, checksDesign, isOpen, isUiKind, Lock, LOCK_FILE, LOCK_MAX, LOCK_MIN, lockAsk, lockNote, mayTouchScreen, noteOf, parseBrief, secretsNote } from "./briefs.ts";
import { fencedFile, isVerifying, readVerdict, runVerifier, SENT_BACK, sendBack, VERIFY_FILE, VERIFY_MS, VERIFY_PENDING, VERIFY_PID, verdictLines, type StoredVerdict, type Verdict } from "./verify.ts";
import { secretEnv } from "./secrets.ts";
import { DESIGN_MATCH, FINDING_TAGS, FIX_MARK, GATES, RESOLUTIONS, contract, currentMethod, tasteSection, type Gate } from "./contract.ts";
import { commandOf, notify, shell, stopGroup, stopWithChildren } from "./os.ts";
import { APPROVED, approvedLine, beforeAskList, CHECK_END, isEngineTurn, TASK_NONE, TASK_OPEN, withoutChecks } from "./marks.ts";
import { PLAYBOOK_NAMED, promptContext, readTasks, readUses, skillAsks, VERIFY_SKILL } from "./steps.ts";
import { isNote, NOTES_DIR, readNotes } from "./notes.ts";
import { inside } from "./paths.ts";
import { renderMode } from "./mode.ts";
import { type Lang, tr } from "./lang.ts";
import { webNewsText } from "./webnews.ts";
import { HOME, MAX_RUNS_CEILING, ROOT, loadProfile } from "./profile.ts";
import { NOTHING_SAID } from "./transcript.ts";
import { getSecret, workerEnv } from "./secrets.ts";
import { hasOwnWork, type Landing, landingOf, NOT_LANDED } from "./landing.ts";
import { hasLiveSession, liveSessionCwds, liveSessions, ownerIsGone, type LiveSession } from "./sessions.ts";

export const RUNS = join(ROOT, "runs");
const SKILL_READS = ["Read(~/.claude/plugins/**)", "Read(~/.claude/skills/**)"];
const FIRST_PORT = 4101;
const WORKER_TOOLS = ["Bash", "Read", "Edit", "Write", "Skill", "Agent", "SendMessage", "TaskCreate", "TaskUpdate", "TaskList", "TaskStop", "WebSearch", "WebFetch"];
const WORKER_MODEL = "opus";
export const COMMAND_FILE = "command.json";
export const VERIFY_COMMAND_FILE = "verify-command.json";

const GATE_DENY: Record<Gate, string[]> = {
  push: [],
  "shared-write": [
    ...["mr create", "mr merge", "mr approve", "mr revoke", "mr close", "mr reopen", "mr update", "mr note", "mr delete", "mr rebase", "issue", "repo create", "repo delete", "repo fork", "repo archive", "repo transfer", "repo update", "release", "variable", "label", "snippet", "schedule", "ci delete", "ci cancel", "ci run", "auth", "config"].map((c) => `Bash(glab ${c}*)`),
    ...["-X", "--method", "-f ", "--field", "-F ", "--raw-field", "--input"].map((f) => `Bash(glab api*${f}*)`),
    "Bash(gh issue *)", "Bash(gh pr *)", "Bash(gh repo *)", "Bash(*curl*-X POST*)", "Bash(*curl*-X PUT*)", "Bash(*curl*-X DELETE*)"],
  delete: ["Bash(rm -rf *)", "Bash(git branch -D *)","Bash(git clean *)"],
};
const ALWAYS_DENY = ["Bash(*--no-verify*)", "Bash(*core.hooksPath*)", "Bash(*core.hookspath*)", "Bash(*GIT_CONFIG*)", "Bash(*env -i*)", "Bash(*pushurl*)", "Bash(security *)", "Bash(*Bun.secrets*)"];

const LEDGER_RESULTS = ["pass", "fail", "not-checked", "waived"] as const;

const Report = z.object({
  outcome: z.enum(["done", "blocked", "needs-approval", "needs-input"]),
  did: z.string(),
  pending: z.string(),
  discovered: z.string(),
  verified: z.string(),
  clicked: z.array(z.object({ what: z.string(), where: z.string(), result: z.string() })),
  inputs_tried: z.array(z.object({ input: z.string(), result: z.string() })),
  design: z.array(z.object({ part: z.string(), match: z.enum(DESIGN_MATCH), why: z.string(), image: z.string() })),
  removed: z.array(z.string()),
  ideas: z.array(z.string()),
  gates_requested: z.array(z.enum(GATES)),
  ledger: z.array(z.object({ ask: z.string().describe("The ask's id alone, such as d1"), where: z.string(), how: z.string(), evidence: z.string(), result: z.enum(LEDGER_RESULTS) })),
  review: z.object({
    rounds: z.number().int().nonnegative(),
    findings: z.array(z.object({ tag: z.enum(FINDING_TAGS), class: z.string(), where: z.string(), resolution: z.enum(RESOLUTIONS) })),
  }),
  locks: z.array(z.object({ lock: z.string().describe("The lock's id alone, such as l1"), options: z.array(z.object({ name: z.string().describe("A short label such as A"), file: z.string().describe("Absolute path of the still, table or diagram"), why: z.string() })) })),
  question: z.string().optional(),
  answers: z.array(z.string()).max(4).describe("Short replies the owner can press to answer question, your recommendation first. Empty when question asks more than one thing or has no fixed choices"),
});
export type Report = z.infer<typeof Report>;

const StoredReport = Report.extend({ clicked: Report.shape.clicked.default([]), inputs_tried: Report.shape.inputs_tried.default([]), design: Report.shape.design.default([]), removed: Report.shape.removed.default([]), ideas: Report.shape.ideas.default([]), ledger: Report.shape.ledger.default([]), review: Report.shape.review.default({ rounds: 0, findings: [] }), locks: Report.shape.locks.default([]), answers: Report.shape.answers.catch([]).default([]) });
export const readsAsReport = (value: unknown) => StoredReport.safeParse(value).success;
const { $schema: _draft, ...reportSchema } = z.toJSONSchema(Report);
const REPORT_SCHEMA = JSON.stringify(reportSchema);

const ClaudeResult = z.object({
  subtype: z.string(),
  is_error: z.boolean(),
  num_turns: z.number().optional(),
  result: z.string().optional(),
  structured_output: z.unknown().optional(),
});

const RunFile = z.object({
  id: z.string(),
  agent: z.string().optional(),
  project: z.string(),
  repo: z.string(),
  slug: z.string(),
  worktree: z.string(),
  branch: z.string(),
  base: z.string(),
  session: z.string(),
  port: z.number(),
  startedAt: z.string(),
  secrets: z.array(z.string()).default([]),
  isolated: z.boolean().default(false),
  probe: z.boolean().default(false),
  kind: z.string().optional(),
  lang: z.enum(["th", "en"]).default("th"),
  asks: z.array(Ask).default([]),
  locks: z.array(Lock).default([]),
});
export type Run = Omit<z.infer<typeof RunFile>, "agent"> & { agent: string };

const agentOf = (branch: string) => branch.split("/")[0]!;

export function readRunFile(id: string): Run {
  const file = RunFile.parse(JSON.parse(readFileSync(join(runDir(id), "run.json"), "utf8")));
  return { ...file, agent: file.agent ?? agentOf(file.branch) };
}

export type RunStatus = "running" | "finished" | "crashed" | "closed";

export type RunView = Run & {
  verify: StoredVerdict | null;
  verifying: boolean;
  status: RunStatus;
  turn: number;
  report: Report | null;
  rawResult: string | null;
  answer: string | null;
  stop: "stopped" | "killed" | null;
  owner: string | null;
  handling: string | null;
  commits: string[];
  pushed: boolean;
  landing: Landing;
};

const runDir = (id: string) => join(RUNS, id);
const turnDir = (id: string, n: number) => join(runDir(id), `turn-${n}`);
const queueDir = (id: string) => join(runDir(id), "queue");
const ownerFile = (id: string) => join(runDir(id), "owner");
const handlingFile = (id: string) => join(runDir(id), "handling");
const webFile = (id: string, n: number) => join(turnDir(id, n), "web.json");
const toldFile = (id: string, n: number) => join(turnDir(id, n), "told");
export const isFromWeb = (id: string, n: number) => existsSync(webFile(id, n));
const WebAnswer = z.object({ said: z.string() });
const Handling = z.object({ turn: z.number(), at: z.number(), note: z.string() });
export const HANDLING_MS = 2 * 60 * 60_000;
export const REVIEW_MS = 10 * 60_000;

function handlingOf(id: string, turn: number, now = Date.now()): string | null {
  if (!existsSync(handlingFile(id))) return null;
  const h = (() => {
    try {
      return Handling.safeParse(JSON.parse(readFileSync(handlingFile(id), "utf8")));
    } catch {
      return null;
    }
  })();
  return h?.success && h.data.turn === turn && now - h.data.at < HANDLING_MS ? h.data.note : null;
}

export function handle(id: string, note: string) {
  claim(id, false);
  const v = readRun(id);
  if (v.status !== "finished" || v.report?.outcome === "done") throw new Error(tr(`${id} ไม่ได้รอคำตอบอยู่ (${v.status}${v.report ? ` · ${v.report.outcome}` : ""})`, `${id} is not waiting for an answer (${v.status}${v.report ? ` · ${v.report.outcome}` : ""})`));
  writeFileSync(handlingFile(id), JSON.stringify({ turn: v.turn, at: Date.now(), note }));
}

export const thisSession = (): string | null => process.env.CLAUDE_CODE_SESSION_ID || null;

export function claim(id: string, take: boolean) {
  const owner = readRun(id).owner;
  const session = thisSession();
  if (!session || owner === session) return;
  if (owner && !take && !ownerIsGone(owner, liveSessions())) throw new Error(tr(`งาน ${id} เป็นของ session อื่น (${owner}) · ทำต่อใน session นั้นด้วย claude --resume ${owner} หรือใส่ --take เพื่อรับมาเป็นของ session นี้`, `run ${id} belongs to another session (${owner}) · carry on there with claude --resume ${owner}, or add --take to move it to this session`));
  writeFileSync(ownerFile(id), session);
}

const Queued = z.object({ message: z.string(), approve: z.array(z.enum(GATES)), check: z.boolean().optional(), clickCheck: z.boolean().optional(), fix: z.boolean().optional(), pick: z.boolean().optional(), sentBack: z.boolean().optional() });
type Queued = z.infer<typeof Queued>;

function resolveRepo(project: string, devRoot: string | null): string {
  if (isAbsolute(project)) {
    if (!existsSync(join(project, ".git"))) throw new Error(tr(`ไม่ใช่ git repo: ${project}`, `not a git repo: ${project}`));
    return project;
  }
  if (!devRoot) throw new Error(tr("ยังไม่ได้ตั้ง devRoot: ใช้ path เต็มของ repo หรือ bun twin.ts profile devRoot=<path>", "devRoot is not set: use the full path of the repo, or run bun twin.ts profile devRoot=<path>"));
  const names = readdirSync(devRoot).filter((d) => existsSync(join(devRoot, d, ".git")));
  const exact = names.find((n) => n === project);
  if (exact) return join(devRoot, exact);
  const matches = names.filter((n) => n.includes(project));
  if (matches.length === 1) return join(devRoot, matches[0]!);
  throw new Error(matches.length ? tr(`ชื่อกำกวม "${project}": ${matches.join(", ")}`, `"${project}" matches more than one project: ${matches.join(", ")}`) : tr(`ไม่พบ project "${project}"`, `project "${project}" is not found`));
}

async function freePort(): Promise<number> {
  const taken = new Set(listRuns().filter((r) => r.status !== "closed").map((r) => r.port));
  for (let p = FIRST_PORT; p < FIRST_PORT + 100; p++) {
    if (taken.has(p)) continue;
    try {
      Bun.listen({ hostname: "127.0.0.1", port: p, socket: { data() {} } }).stop(true);
      return p;
    } catch {}
  }
  throw new Error(tr("ไม่มี port ว่าง", "no free port"));
}

const prePush = (agent: string, branch: string, commonDir: string, urls: string[]) => `#!/bin/sh
here=$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null)
case "$here" in ${q(commonDir)}) ;; *) case "$2" in ${urls.length ? urls.map(q).join("|") : "''"}) ;; *) exit 0 ;; esac ;; esac
while read lref lsha rref rsha; do
  case "$lsha" in *[!0]*) ;; *) echo "${agent}: deleting a remote branch needs approval (gate: push)" >&2; exit 1 ;; esac
  [ "$rref" = "refs/heads/${branch}" ] || { echo "${agent}: you may push only ${branch} yourself; $rref needs approval (gate: push)" >&2; exit 1; }
done
exit 0
`;

const withoutGitConfig = (env: NodeJS.ProcessEnv) => Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/.test(k)));

async function identityEnv(repo: string): Promise<Record<string, string>> {
  const read = async (key: string) => (await $`git -C ${repo} config --get ${key}`.quiet().nothrow()).text().trim();
  const [name, email] = await Promise.all([read("user.name"), read("user.email")]);
  return {
    ...(name ? { GIT_AUTHOR_NAME: name, GIT_COMMITTER_NAME: name } : {}),
    ...(email ? { GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_EMAIL: email } : {}),
  };
}

async function pushBlockEnv(run: Run, blocked: boolean): Promise<Record<string, string>> {
  await $`git -C ${run.worktree} config --worktree --unset remote.origin.pushurl`.quiet().nothrow();
  await $`git -C ${run.worktree} config --worktree --unset core.hooksPath`.quiet().nothrow();
  if (!blocked) return {};
  const hooks = join(runDir(run.id), "hooks");
  mkdirSync(hooks, { recursive: true });
  const commonDir = (await $`git -C ${run.repo} rev-parse --path-format=absolute --git-common-dir`.quiet()).text().trim();
  const urls = (await $`git -C ${run.repo} config --get-regexp ${"^remote\\..*\\.(push)?url$"}`.quiet().nothrow()).text().split("\n").map((l) => l.split(" ").slice(1).join(" ")).filter(Boolean);
  writeFileSync(join(hooks, "pre-push"), prePush(run.agent, run.branch, commonDir, urls));
  chmodSync(join(hooks, "pre-push"), 0o755);
  return { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: "core.hooksPath", GIT_CONFIG_VALUE_0: hooks };
}

function settingsFor(approved: Gate[]) {
  const deny = [...ALWAYS_DENY, ...GATES.filter((g) => !approved.includes(g)).flatMap((g) => GATE_DENY[g])];
  return { env: { CLAUDE_CODE_ENABLE_TODO_TOOLS: "1" }, permissions: { allow: SKILL_READS, deny } };
}

const q = (s: string) => `'${s.replaceAll("'", `'\\''`)}'`;

const INSTALLERS = [
  ["bun.lock", [process.execPath, "install", "--frozen-lockfile"]],
  ["bun.lockb", [process.execPath, "install", "--frozen-lockfile"]],
  ["pnpm-lock.yaml", ["pnpm", "install", "--frozen-lockfile"]],
  ["yarn.lock", ["yarn", "install", "--frozen-lockfile"]],
  ["package-lock.json", ["npm", "ci"]],
] as const;

function installStep(worktree: string): string[] {
  if (existsSync(join(worktree, "node_modules"))) return [];
  const installer = INSTALLERS.find(([lock]) => existsSync(join(worktree, lock)));
  return installer ? [installer[1].map(q).join(" ")] : [];
}

async function spawnTurn(run: Run, n: number, prompt: string, approved: Gate[]) {
  const pushEnv = await pushBlockEnv(run, !approved.includes("push"));
  const dir = turnDir(run.id, n);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "prompt.md"), prompt);
  writeFileSync(join(dir, "head"), Bun.spawnSync(["git", "-C", run.worktree, "rev-parse", "HEAD"]).stdout.toString().trim());
  writeFileSync(join(dir, "settings.json"), JSON.stringify(settingsFor(approved), null, 2));
  const args = [
    "claude", "-p", "--model", WORKER_MODEL, "--output-format", "json", "--json-schema", REPORT_SCHEMA,
    "--permission-mode", "auto", "--permission-prompts", "none", "--settings", join(dir, "settings.json"),
    "--tools", WORKER_TOOLS.join(","), "--strict-mcp-config",
    ...(run.isolated ? ["--setting-sources", "project,local"] : []),
    ...(run.probe ? ["--no-session-persistence"] : []),
    ...(n === 1
      ? ["--session-id", run.session, "-n", `${run.agent}-${run.slug}`, "--append-system-prompt-file", join(runDir(run.id), "contract.md")]
      : ["--resume", run.session]),
  ];
  writeFileSync(join(dir, COMMAND_FILE), `${JSON.stringify(args)}\n`);
  const twin = (sub: string) => [process.execPath, join(ROOT, "twin.ts"), sub, run.id].map(q).join(" ");
  const inner = [
    `cd ${q(run.worktree)}`,
    ...installStep(run.worktree).map((cmd) => `${cmd} > ${q(join(dir, "deps.log"))} 2>&1`),
    `TWIN_PORT=${run.port} ${args.map(q).join(" ")} < ${q(join(dir, "prompt.md"))} > ${q(join(dir, "result.json"))} 2> ${q(join(dir, "err.log"))}`,
    `code=$?`,
    `${twin("_clickcheck")} > ${q(join(dir, "clickcheck.log"))} 2>&1`,
    `${twin("_drain")} ${n} > ${q(join(dir, "drain.log"))} 2>&1`,
    `echo $code > ${q(join(dir, "exit"))}`,
    `${twin("_drain")} ${n} >> ${q(join(dir, "drain.log"))} 2>&1`,
    `${twin("_verify")} ${n} --mark >> ${q(join(dir, "verify.log"))} 2>&1`,
    `${twin("_verify")} ${n} > ${q(join(dir, "verify.log"))} 2>&1`,
    twin("_done"),
  ].join("; ");
  const env = await workerEnv(run.secrets);
  const identity = await identityEnv(run.repo);
  const worker = spawn(shell(), ["-c", inner], { env: { ...withoutGitConfig(process.env), ...env, ...pushEnv, ...identity }, detached: true, stdio: "ignore" });
  worker.unref();
  writeFileSync(join(dir, "pid"), String(worker.pid ?? ""));
}

export function lastTurn(id: string): number {
  return Math.max(0, ...readdirSync(runDir(id)).filter((f) => f.startsWith("turn-") && existsSync(join(runDir(id), f, "pid"))).map((f) => Number(f.slice(5))));
}

const alive = (pidFile: string) => {
  if (!existsSync(pidFile)) return false;
  try {
    process.kill(Number(readFileSync(pidFile, "utf8")), 0);
    return true;
  } catch {
    return false;
  }
};

const STOPS = new Map<string, "stopped" | "killed">([["129", "stopped"], ["130", "stopped"], ["143", "stopped"], ["137", "killed"]]);
const NO_TURN = { report: null, rawResult: null, answer: null, stop: null };

function parseTurn(dir: string): Pick<RunView, "report" | "rawResult" | "answer" | "stop"> {
  const text = existsSync(join(dir, "result.json")) ? readFileSync(join(dir, "result.json"), "utf8") : "";
  const parsed = (() => {
    try {
      return ClaudeResult.safeParse(JSON.parse(text));
    } catch {
      return null;
    }
  })();
  const r = parsed?.success ? StoredReport.safeParse(parsed.data.structured_output) : null;
  const report = r?.success ? r.data : null;
  const answer = parsed?.success ? (parsed.data.result ?? null) : null;
  const rawResult = report ? null : (answer ?? (text || readFileSync(join(dir, "err.log"), "utf8"))).slice(0, 2000);
  const stop = report ? null : (STOPS.get(readFileSync(join(dir, "exit"), "utf8").trim()) ?? null);
  return { report, rawResult, answer, stop };
}

export function readTurn(run: Pick<Run, "id">, n: number) {
  const dir = turnDir(run.id, n);
  const exit = join(dir, "exit");
  if (!existsSync(exit)) return { turn: n, status: "crashed" as const, finishedAt: null, ...NO_TURN };
  return { turn: n, status: "finished" as const, finishedAt: statSync(exit).mtimeMs, ...parseTurn(dir) };
}

export function readRun(id: string): RunView {
  if (!existsSync(join(runDir(id), "run.json"))) throw new Error(tr(`ไม่มีงาน ${id}: ดูรายการด้วย bun twin.ts runs`, `there is no run ${id}: list them with bun twin.ts runs`));
  const run = readRunFile(id);
  const n = lastTurn(id);
  const dir = turnDir(id, n);
  const { report, rawResult, answer, stop } = existsSync(join(dir, "exit")) ? parseTurn(dir) : NO_TURN;
  const status: RunStatus = existsSync(join(runDir(id), "closed.md"))
    ? "closed"
    : existsSync(join(dir, "exit"))
      ? "finished"
      : alive(join(dir, "pid"))
        ? "running"
        : "crashed";
  const git = (args: string[]) => Bun.spawnSync(["git", "-C", run.repo, ...args]).stdout.toString().trim();
  const closedLine = status === "closed" ? readFileSync(join(runDir(id), "closed.md"), "utf8") : null;
  const commits = closedLine !== null ? [] : git(["log", "--format=%h %s", `${run.base}..${run.branch}`]).split("\n").filter(Boolean);
  const remoteHead = closedLine !== null ? "" : git(["rev-parse", "-q", "--verify", `refs/remotes/origin/${run.branch}`]);
  const localHead = closedLine !== null ? "" : git(["rev-parse", run.branch]);
  const pushed = closedLine !== null ? closedLine.includes("· pushed true") : !!remoteHead && remoteHead === localHead;
  const owner = existsSync(ownerFile(id)) ? readFileSync(ownerFile(id), "utf8").trim() || null : null;
  const finishedAt = status === "finished" ? statSync(join(dir, "exit")).mtimeMs : 0;
  const reviewing = owner && Date.now() - finishedAt < REVIEW_MS ? `${run.agent} is reviewing this turn before it asks you` : null;
  const handling = status === "finished" ? (handlingOf(id, n) ?? reviewing) : null;
  const verifying = isVerifying(dir, alive);
  const unanswered = status !== "running" && !verifying && existsSync(join(dir, SENT_BACK));
  const startedAt = join(turnDir(id, 1), "head");
  const from = existsSync(startedAt) ? readFileSync(startedAt, "utf8").trim() || null : null;
  const landing = status === "finished" && hasOwnWork(run.repo, from, run.branch) ? landingOf(run.repo, run.branch) : NOT_LANDED;
  return { ...run, landing, owner, handling, status, turn: n, report, rawResult, answer, stop, commits, pushed, verify: readVerdict(dir) ?? (unanswered ? readVerdict(turnDir(id, n - 1)) : null), verifying };
}

export function listRuns(): RunView[] {
  if (!existsSync(RUNS)) return [];
  return readdirSync(RUNS)
    .filter((d) => existsSync(join(RUNS, d, "run.json")))
    .flatMap((d) => {
      try {
        const v = readRun(d);
        return v.probe ? [] : [v];
      } catch {
        return [];
      }
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}

export function openRunIds(): string[] {
  if (!existsSync(RUNS)) return [];
  return readdirSync(RUNS).filter((d) => existsSync(join(RUNS, d, "run.json")) && !existsSync(join(RUNS, d, "closed.md")));
}

export type RunStart = { project: string; startedAt: string };
const starts = new Map<string, RunStart | null>();

export function runStarts(): RunStart[] {
  if (!existsSync(RUNS)) return [];
  return readdirSync(RUNS).flatMap((id) => {
    let start = starts.get(id);
    if (start === undefined) {
      if (!existsSync(join(RUNS, id, "run.json"))) return [];
      try {
        const run = readRunFile(id);
        start = run.probe || !existsSync(run.repo) ? null : { project: run.project, startedAt: run.startedAt };
      } catch {
        start = null;
      }
      starts.set(id, start);
    }
    return start ?? [];
  });
}

export const briefOf = (id: string): string => {
  const file = join(turnDir(id, 1), "prompt.md");
  return existsSync(file) ? readFileSync(file, "utf8") : "";
};

export const hasQueued = (id: string): boolean => existsSync(queueDir(id)) && readdirSync(queueDir(id)).some((f) => f.endsWith(".json"));

const transcripts = new Map<string, string>();

export function transcriptOf(session: string): string | null {
  const known = transcripts.get(session);
  if (known && existsSync(known)) return known;
  const projects = join(HOME, ".claude/projects");
  if (!existsSync(projects)) return null;
  for (const d of readdirSync(projects)) {
    const p = join(projects, d, `${session}.jsonl`);
    if (!existsSync(p)) continue;
    transcripts.set(session, p);
    return p;
  }
  return null;
}

const transcript = (run: Pick<Run, "session">) => transcriptOf(run.session);

const TAIL_BYTES = 256 * 1024;

export function* tailLines(file: string): Generator<string> {
  const fd = openSync(file, "r");
  try {
    let end = fstatSync(fd).size;
    let rest = Buffer.alloc(0);
    for (let step = TAIL_BYTES; end > 0; step *= 2) {
      const start = Math.max(0, end - step);
      const chunk = Buffer.alloc(end - start);
      readSync(fd, chunk, 0, chunk.length, start);
      const all = Buffer.concat([chunk, rest]);
      const cut = start === 0 ? 0 : all.indexOf(10) + 1;
      end = start;
      if (start > 0 && cut === 0) {
        rest = all;
        continue;
      }
      rest = all.subarray(0, cut);
      yield* all.subarray(cut).toString("utf8").split("\n").filter(Boolean).reverse();
    }
  } finally {
    closeSync(fd);
  }
}

function lastText(file: string): string | null {
  for (const l of tailLines(file)) {
    try {
      const j = JSON.parse(l) as { type?: string; message?: { content?: { type: string; text?: string }[] } };
      const text = j.type === "assistant" ? j.message?.content?.find((c) => c.type === "text")?.text : undefined;
      if (text && text !== NOTHING_SAID) return text.replace(/\s+/g, " ").slice(0, 300);
    } catch {}
  }
  return null;
}

export function lastWords(run: Run): string | null {
  const p = transcript(run);
  return p ? lastText(p) : null;
}

const SubagentMeta = z.object({ agentType: z.string(), description: z.string(), model: z.string().optional(), finished: z.boolean().optional() });

export type SubagentSummary = { id: string; type: string; description: string; model: string; isRunning: boolean; doing: string; activeAt: number };

function subagents(dir: string): SubagentSummary[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".meta.json"))
    .flatMap((f) => {
      const meta = SubagentMeta.safeParse(JSON.parse(readFileSync(join(dir, f), "utf8")));
      const log = join(dir, f.replace(/\.meta\.json$/, ".jsonl"));
      if (!meta.success || !existsSync(log)) return [];
      return [
        {
          id: f.replace(/\.meta\.json$/, ""),
          type: meta.data.agentType.replace(/^[a-z-]+:/, "").replace(/-(low|medium|high|xhigh|max)$/, "").replace(/^effort$/, "general"),
          description: meta.data.description,
          model: meta.data.model ?? "",
          isRunning: meta.data.finished !== true,
          doing: meta.data.finished === true ? "" : (lastText(log) ?? "").slice(0, 200),
          activeAt: statSync(log).mtimeMs,
        },
      ];
    })
    .sort((a, b) => Number(b.isRunning) - Number(a.isRunning) || b.activeAt - a.activeAt);
}

export type ReportSummary = { did: string; pending: string; discovered: string; verified: string; question: string | null; clicked: string[]; checked: string[]; ideas: string[]; commits: string[] };
export type OwnerSession = { state: "live"; name: string; where: LiveSession["where"]; status: string } | { state: "closed" };

export type RunSummary = {
  id: string;
  owner: string | null;
  ownerSession: OwnerSession | null;
  handling: string | null;
  report: ReportSummary | null;
  project: string;
  slug: string;
  status: RunStatus;
  outcome: Report["outcome"] | null;
  answered: boolean;
  gates: Gate[];
  turn: number;
  doing: string;
  news: string | null;
  agents: SubagentSummary[];
  commits: number;
  landing: Landing;
  activeAt: number;
};

function ownerSession(owner: string | null, live: LiveSession[] | null): OwnerSession | null {
  if (!owner || live === null) return null;
  const s = live.find((l) => l.sessionId === owner);
  return s ? { state: "live", name: s.name, where: s.where, status: s.status } : { state: "closed" };
}

export function summarize(v: RunView, live: LiveSession[] | null = null): RunSummary {
  const p = transcript(v);
  const doing = v.status === "running" ? lastWords(v) : v.handling ? v.handling : v.report ? (v.report.question || (v.report.outcome === "blocked" && !["", "-"].includes(v.report.pending.trim()) ? v.report.pending : v.report.did)) : v.stop ? "Stopped before it finished" : v.rawResult;
  return {
    id: v.id,
    owner: v.owner,
    ownerSession: ownerSession(v.owner, live),
    handling: v.handling,
    report: v.report
      ? {
          did: v.report.did,
          pending: v.report.pending,
          discovered: v.report.discovered,
          verified: v.report.verified,
          question: v.report.question ?? null,
          clicked: v.report.clicked.map((c) => `${c.what} @ ${c.where} → ${c.result}`),
          checked: [...ledgerLines(v, v.report).map((l) => l.trim()), ...verdictLines(judgedAsks(v, v.report), v.verify, v.verifying, v.lang)],
          ideas: v.report.ideas,
          commits: v.commits,
        }
      : null,
    project: v.project,
    slug: v.slug,
    status: v.status,
    outcome: v.report?.outcome ?? null,
    answered: v.report === null && v.answer !== null,
    gates: v.report?.gates_requested ?? [],
    turn: v.turn,
    doing: (doing ?? "").replace(/\s+/g, " ").slice(0, 200),
    news: webNews(v.id, v.turn),
    agents: p ? subagents(p.replace(/\.jsonl$/, "/subagents")) : [],
    commits: v.commits.length,
    landing: v.landing,
    activeAt: p ? statSync(p).mtimeMs : Date.parse(v.startedAt),
  };
}

const CLAUDE_INSTALL = process.platform === "win32" ? "irm https://claude.ai/install.ps1 | iex" : "curl -fsSL https://claude.ai/install.sh | bash";

const AuthStatus = z.object({ loggedIn: z.boolean() });

export type ClaudeIssue = { why: string; fix: string };

function signedOut(bin: string): boolean {
  try {
    const status = AuthStatus.safeParse(JSON.parse(Bun.spawnSync([bin, "auth", "status"]).stdout.toString()));
    return status.success && !status.data.loggedIn;
  } catch {
    return false;
  }
}

export function claudeIssue(): ClaudeIssue | null {
  const bin = Bun.which("claude");
  if (!bin)
    return {
      why: tr("ไม่พบคำสั่ง claude (Claude Code CLI) จึงส่งงานไปทำใน project อื่นไม่ได้", "The claude command (Claude Code CLI) is not found, so work cannot be sent to other projects"),
      fix: tr(`ติดตั้งด้วย ${CLAUDE_INSTALL} แล้วเปิด terminal ใหม่ พิมพ์ claude หนึ่งครั้งเพื่อล็อกอิน แล้วรัน bun twin.ts setup`, `install it with ${CLAUDE_INSTALL}, open a new terminal, run claude once to sign in, then run bun twin.ts setup`),
    };
  if (signedOut(bin))
    return {
      why: tr("คำสั่ง claude ยังไม่ได้ล็อกอิน จึงส่งงานไปทำใน project อื่นไม่ได้", "The claude command is not signed in, so work cannot be sent to other projects"),
      fix: tr("เปิด terminal พิมพ์ claude แล้วล็อกอินหนึ่งครั้ง", "open a terminal, run claude and sign in once"),
    };
  return null;
}

export function claudeProblem(): string | null {
  const issue = claudeIssue();
  return issue ? `${issue.why}: ${issue.fix}` : null;
}

export async function start(project: string, slug: string, task: string, opts: { contract?: string; isolated?: boolean; probe?: boolean } = {}): Promise<RunView> {
  const noClaude = claudeProblem();
  if (noClaude) throw new Error(noClaude);
  const profile = loadProfile();
  const method = currentMethod();
  const brief = parseBrief(task, profile.name, method);
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(slug)) throw new Error(tr(`slug ต้องเป็น a-z0-9- : ${slug}`, `the slug may use only a-z0-9- : ${slug}`));
  for (const name of brief.secrets) if (!(await getSecret(name))) throw new Error(tr(`ไม่มี secret ${name}: ตั้งด้วย bun twin.ts secret ${name}`, `there is no secret ${name}: set it with bun twin.ts secret ${name}`));
  const running = listRuns().filter((r) => r.status === "running").length;
  if (running >= profile.maxRuns) throw new Error(tr(`มีงานรันอยู่ ${running} งานแล้ว (สูงสุด ${profile.maxRuns}): รอให้งานหนึ่งจบ หรือเพิ่มด้วย bun twin.ts profile maxRuns=${Math.min(profile.maxRuns + 1, MAX_RUNS_CEILING)} (ได้ถึง ${MAX_RUNS_CEILING})`, `runs going now: ${running} (at most ${profile.maxRuns}): wait for one to finish, or allow more with bun twin.ts profile maxRuns=${Math.min(profile.maxRuns + 1, MAX_RUNS_CEILING)} (up to ${MAX_RUNS_CEILING})`));
  const repo = resolveRepo(project, profile.devRoot);
  await $`git -C ${repo} fetch -q origin`.quiet().nothrow();
  const has = async (ref: string) => (await $`git -C ${repo} rev-parse -q --verify ${ref}`.quiet().nothrow()).exitCode === 0;
  const base = (await has("origin/develop")) ? "origin/develop" : (await has("origin/HEAD")) ? "origin/HEAD" : "HEAD";
  const worktree = join(repo, ".claude/worktrees", `${profile.name}-${slug}`);
  const branch = `${profile.name}/${slug}`;
  if (existsSync(worktree)) throw new Error(tr(`มี worktree ${worktree} อยู่แล้ว`, `the worktree ${worktree} already exists`));
  await $`git -C ${repo} worktree add -q -b ${branch} ${worktree} ${base}`.quiet();
  for (const entry of [".claude/worktrees/", ".twin-scratch/", `${KEPT}/`]) excludeIn(repo, entry);
  for (const f of readdirSync(repo)) if (f.startsWith(".env") && !existsSync(join(worktree, f))) copyFileSync(join(repo, f), join(worktree, f));
  const now = new Date();
  const run: Run = {
    id: `${now.toLocaleDateString("sv-SE").slice(5).replace("-", "")}-${now.toTimeString().slice(0, 5).replace(":", "")}-${basename(repo)}-${slug}`.replace(/[^\w.-]/g, "_"),
    agent: profile.name,
    project: basename(repo),
    repo,
    slug,
    worktree,
    branch,
    base,
    session: crypto.randomUUID(),
    port: await freePort(),
    startedAt: now.toISOString(),
    secrets: brief.secrets,
    isolated: opts.isolated === true,
    probe: opts.probe === true,
    kind: brief.kind,
    lang: brief.lang,
    asks: brief.asks,
    locks: brief.locks,
  };
  mkdirSync(runDir(run.id), { recursive: true });
  writeFileSync(join(runDir(run.id), "run.json"), JSON.stringify(run, null, 2));
  const terms = opts.contract ?? contract(profile.name, method, brief.lang);
  const identity = run.isolated && !run.probe && profile.scope === "global" ? renderMode() : null;
  const tasteFile = join(ROOT, "profile", "taste.md");
  const taste = mayTouchScreen(brief.kind) && existsSync(tasteFile) ? tasteSection(readFileSync(tasteFile, "utf8")) : "";
  writeFileSync(join(runDir(run.id), "contract.md"), [terms, identity, taste].filter(Boolean).join("\n\n"));
  const session = thisSession();
  if (session) writeFileSync(ownerFile(run.id), session);
  await spawnTurn(run, 1, brief.prompt, []);
  return readRun(run.id);
}

function addSecrets(id: string, names: string[]): string[] {
  const path = join(runDir(id), "run.json");
  const raw: Record<string, unknown> = JSON.parse(readFileSync(path, "utf8"));
  const have = RunFile.parse(raw).secrets;
  const added = names.filter((n) => !have.includes(n));
  if (!added.length) return [];
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...raw, secrets: [...have, ...added] }, null, 2));
  renameSync(tmp, path);
  return added;
}

export const SKIP_PICK = "skip";

function lockOptions(id: string, lock: string): Report["locks"][number]["options"] {
  for (let n = lastTurn(id); n >= 1; n--) {
    const dir = turnDir(id, n);
    if (!existsSync(join(dir, "exit"))) continue;
    const row = parseTurn(dir).report?.locks.find((r) => askId(r.lock) === lock);
    if (row?.options.length) return row.options;
  }
  return [];
}

export type LockChoice = { lock: string; names: string[] | "skip" };

export function parsePick(p: string): LockChoice {
  const m = p.match(/^(l\d+)=(.+)$/i);
  if (!m) throw new Error(tr(`--pick ต้องเป็น <lock>=<แบบ> เช่น l1=B, l1=A+C หรือ l1=${SKIP_PICK} (ได้ "${p}")`, `--pick must be <lock>=<option>, like l1=B, l1=A+C or l1=${SKIP_PICK} (got "${p}")`));
  if (m[2]!.trim().toLowerCase() === SKIP_PICK) return { lock: m[1]!, names: SKIP_PICK };
  const names = m[2]!.split("+").map((x) => x.trim()).filter(Boolean);
  if (!names.length) throw new Error(tr(`--pick ${p}: ต้องบอกแบบอย่างน้อยหนึ่งแบบ`, `--pick ${p}: name at least one option`));
  return { lock: m[1]!, names };
}

function pickLocks(id: string, picks: LockChoice[]): string[] {
  if (!picks.length) return [];
  if (readRun(id).status === "running") throw new Error(tr(`turn นี้ยังรันอยู่: รอให้จบแล้วค่อยเลือกแบบ (bun twin.ts wait ${id})`, `this turn is still running: wait for it to finish, then pick (bun twin.ts wait ${id})`));
  const path = join(runDir(id), "run.json");
  const raw: Record<string, unknown> = JSON.parse(readFileSync(path, "utf8"));
  const run = RunFile.parse(raw);
  const chosen = picks.map((p) => {
    const lock = run.locks.find((l) => l.id === p.lock.toLowerCase());
    if (!lock) throw new Error(tr(`งานนี้ไม่มีล็อก ${p.lock} (มี: ${run.locks.map((l) => l.id).join(", ") || "ไม่มี"})`, `this run has no lock ${p.lock} (it has: ${run.locks.map((l) => l.id).join(", ") || "none"})`));
    if (!isOpen(lock)) throw new Error(tr(`${lock.id} ตัดสินไปแล้ว: ${lock.waived ? "เจ้าของให้ข้าม" : lock.approved.join(", ")}`, `${lock.id} is already decided: ${lock.waived ? "skipped by the owner" : lock.approved.join(", ")}`));
    if (p.names === SKIP_PICK) return { lock, files: [] };
    const options = lockOptions(id, lock.id);
    const files = [...new Set(p.names.map((x) => x.trim().toLowerCase()))].map((name) => {
      const i = options.findIndex((x) => x.name.trim().toLowerCase() === name);
      const o = options[i];
      if (!o) throw new Error(tr(`${lock.id} ไม่มีแบบ "${name}" ใน report (มี: ${options.map((x) => x.name).join(", ") || "ไม่มี"})`, `${lock.id} has no option "${name}" in the report (it has: ${options.map((x) => x.name).join(", ") || "none"})`));
      if (!isAbsolute(o.file) || !LOCK_FILE.test(o.file) || !existsSync(o.file)) throw new Error(tr(`${lock.id} แบบ ${o.name} ชี้ไฟล์ที่ไม่มีอยู่: ${o.file}`, `${lock.id} option ${o.name} points to a file that does not exist: ${o.file}`));
      return { ...o, index: i + 1 };
    });
    return { lock, files };
  });
  const dup = chosen.map((c) => c.lock.id).find((l, i, all) => all.indexOf(l) !== i);
  if (dup) throw new Error(tr(`--pick ${dup} ซ้ำ: เลือกครั้งเดียวต่อล็อก ผสมด้วย + เช่น ${dup}=A+C`, `--pick ${dup} is given twice: pick once per lock, and mix with +, like ${dup}=A+C`));
  const dir = join(runDir(id), "locks");
  mkdirSync(dir, { recursive: true });
  const approved = new Map(
    chosen.map(({ lock, files }) => [
      lock.id,
      files.map((o) => {
        const to = join(dir, `${lock.id}-${o.index}${extname(o.file).toLowerCase()}`);
        copyFileSync(o.file, to);
        return to;
      }),
    ]),
  );
  const locks = run.locks.map((l) => (approved.has(l.id) ? { ...l, approved: approved.get(l.id)!, waived: !approved.get(l.id)!.length } : l));
  const added = locks.filter((l) => approved.has(l.id) && l.approved.length).map((l) => lockAsk(l, run.lang));
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify({ ...raw, locks, asks: [...run.asks.filter((a) => !approved.has(a.id)), ...added] }, null, 2));
  renameSync(tmp, path);
  const waiting = locks.some(isOpen);
  return chosen.map(({ lock, files }) =>
    !files.length
      ? `The owner skipped the pick for ${lock.id} (${lock.part}): decide this part yourself, per the brief.`
      : `The owner picked ${files.map((o) => o.name).join(" + ")} for ${lock.id} (${lock.part}): ${approved.get(lock.id)!.join(", ")} ${waiting ? "Keep it for now: build nothing until every lock is picked." : "Build this part from it."}`,
  );
}

export class MovedOn extends Error {}

export async function followup(id: string, approve: Gate[], message: string, opts: { take?: boolean; secrets?: string[]; fix?: boolean; picks?: LockChoice[]; web?: { answers: number; said: string } } = {}): Promise<{ queued: boolean; view: RunView }> {
  if (readRun(id).status === "closed") throw new Error(tr("งานนี้ปิดแล้ว", "this run is closed"));
  for (const name of opts.secrets ?? []) if (!(await getSecret(name))) throw new Error(tr(`ไม่มี secret ${name}: ตั้งด้วย bun twin.ts secret ${name}`, `there is no secret ${name}: set it with bun twin.ts secret ${name}`));
  claim(id, opts.take === true);
  const pickedIds = new Set((opts.picks ?? []).map((p) => p.lock.toLowerCase()));
  const unpicked = readRunFile(id).locks.filter((l) => isOpen(l) && !pickedIds.has(l.id));
  if (approve.includes("push") && unpicked.length) throw new Error(tr(`ยังมีล็อกที่เจ้าของยังไม่เลือกแบบ (${unpicked.map((l) => l.id).join(", ")}): เลือกด้วย --pick ก่อน push`, `the owner has not picked an option for every lock (${unpicked.map((l) => l.id).join(", ")}): pick with --pick before push`));
  const noClaude = claudeProblem();
  if (noClaude) throw new Error(noClaude);
  if (opts.web === undefined) return send(id, approve, message, opts, false);
  const { answers, said } = opts.web;
  const next = turnDir(id, answers + 1);
  if (lastTurn(id) !== answers || readRun(id).status === "running" || !claimTurn(id, answers + 1)) throw new MovedOn(tr(`งานนี้ไปต่อจาก turn ${answers} แล้ว`, `this run has moved on from turn ${answers}`));
  try {
    writeFileSync(webFile(id, answers + 1), JSON.stringify({ said } satisfies z.infer<typeof WebAnswer>));
    return await send(id, approve, message, opts, true);
  } catch (e) {
    if (!existsSync(join(next, "pid"))) rmSync(next, { recursive: true, force: true });
    throw e;
  }
}

function answeredTurn(id: string, turn: number): number {
  const has = (name: string) => existsSync(join(turnDir(id, turn), name));
  return turn > 1 && CHECK_MARKS.some(has) && !has("touch") ? answeredTurn(id, turn - 1) : turn;
}

export function webNews(id: string, latest: number): string | null {
  const turn = answeredTurn(id, latest);
  if (!existsSync(webFile(id, turn)) || existsSync(toldFile(id, turn))) return null;
  try {
    return webNewsText(id, turn, WebAnswer.parse(JSON.parse(readFileSync(webFile(id, turn), "utf8"))).said);
  } catch {
    return null;
  }
}

export function markTold(id: string, latest: number): void {
  const turn = answeredTurn(id, latest);
  if (!existsSync(webFile(id, turn))) throw new Error(tr(`turn ${turn} ของ ${id} ไม่ได้ตอบจากหน้าเว็บ`, `turn ${turn} of ${id} was not answered on the web page`));
  writeFileSync(toldFile(id, turn), "");
}

async function send(id: string, approve: Gate[], message: string, opts: { secrets?: string[]; fix?: boolean; picks?: LockChoice[] }, isClaimed: boolean): Promise<{ queued: boolean; view: RunView }> {
  const picked = pickLocks(id, opts.picks ?? []);
  const added = addSecrets(id, opts.secrets ?? []);
  const run = readRunFile(id);
  const body = [...picked, message].filter(Boolean).join("\n");
  const text = added.length ? `${body}\n\n${secretsNote(added, run.agent)}` : body;
  mkdirSync(queueDir(id), { recursive: true });
  const file = join(queueDir(id), `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.json`);
  writeFileSync(file, JSON.stringify({ message: text, approve, fix: opts.fix === true, pick: picked.length > 0 && !message.trim() }));
  const { status, turn } = readRun(id);
  if (status !== "running") await drain(id, turn, isClaimed);
  const view = readRun(id);
  if (approve.length && existsSync(file) && existsSync(join(turnDir(id, lastTurn(id)), SENT_BACK))) {
    rmSync(file);
    throw new Error(tr("ผู้ตรวจอิสระเพิ่งส่งงานนี้กลับไปแก้ งานที่คุณเห็นจึงยังเปลี่ยนได้ อนุมัติใหม่เมื่อ turn นี้จบ", "the independent check just sent this run back to work, so what you saw may still change: approve again when this turn ends"));
  }
  return { queued: existsSync(file) || view.turn === turn, view };
}

const UI_FILE = /\.(tsx|jsx|vue|svelte|astro|html|css|scss|mdx)$/;
const CHECKS: { file: RegExp; skip?: RegExp; tried: (r: Report, run: Run) => boolean; ask: (files: string) => string }[] = [
  {
    file: UI_FILE,
    tried: (r) => r.clicked.length > 0,
    ask: (files) => `This turn changed UI files but nothing was clicked on the real page: ${files}. Click as far as the change reaches, per the contract, fix what you find, and list every click in clicked.`,
  },
  {
    file: /\.(ts|mts|cts|js|mjs|cjs|py|go|rs|php|rb)$/,
    skip: /(^|\/)(test|tests|__tests__|__mocks__|spec|e2e)\/|\.(test|spec)\.|_test\.(go|py)$|(^|\/)(test_[^/]*\.py|conftest\.py)$|\.d\.ts$/,
    tried: (r) => r.inputs_tried.length > 0,
    ask: (files) => `This turn changed code that takes input but tried no input the brief did not list: ${files}. Try them per the contract's input rule (empty, zero, negative, fractional, huge, malformed, wrong type, encoded or duplicated), fix what is wrong, add tests, and list every one in inputs_tried.`,
  },
  {
    file: UI_FILE,
    tried: (r, run) => !checksDesign(run.kind) || r.design.length > 0,
    ask: (files) => `This job has a design, but this turn changed UI without comparing it with the design: ${files}. Have a design reviewer (a subagent that did not write the change) compare every frame of the design with a screenshot of every tab and modal, per the contract's design rule, fix what differs where you can, and put every row in design.`,
  },
];
const CHECK_MARKS = ["check", "click-check"];
const TEST_DATA = /(^|\/)(fixtures|fixtures-[^/]+|testdata)\//;

const SCRATCH_DIR = ".twin-scratch/";

export function lockProblems(locks: Lock[], report: Pick<Report, "outcome" | "locks">, changed: string[]): string[] {
  const open = locks.filter(isOpen);
  if (!open.length) return [];
  const ids = open.map((l) => l.id).join(", ");
  const touched = changed.filter((f) => !f.startsWith(SCRATCH_DIR));
  const rows = new Map(report.locks.map((r) => [askId(r.lock), r]));
  const bad = open.flatMap((l) => {
    const row = rows.get(l.id);
    if (!row) return [`${l.id} (${l.part}) has no options to pick from`];
    const names = new Set(row.options.map((o) => o.name.trim().toLowerCase()));
    const files = row.options.filter((o) => !isAbsolute(o.file) || !LOCK_FILE.test(o.file) || !existsSync(o.file)).map((o) => o.file || "(empty)");
    return [
      ...(row.options.length < LOCK_MIN || row.options.length > LOCK_MAX ? [`${l.id} has ${row.options.length} options and needs ${LOCK_MIN}-${LOCK_MAX}`] : []),
      ...(names.size !== row.options.length || [...names].some((n) => !n) ? [`${l.id} option names must not be empty or repeated`] : []),
      ...(files.length ? [`${l.id} points at files that are not the absolute path of an existing image (.png .jpg .webp .gif .svg) or .md: ${files.join(", ")}`] : []),
    ];
  });
  return [
    ...(touched.length ? [`Lock ${ids} is not approved yet, but this turn changed tracked files: ${touched.slice(0, 8).join(", ")}${touched.length > 8 ? ` and ${touched.length - 8} more` : ""}. Put those files back as they are on the base first (move the work to ${SCRATCH_DIR} to keep it), and build nothing real until the owner picks.`] : []),
    ...(bad.length ? [`${bad.join(" · ")}: make ${LOCK_MIN}-${LOCK_MAX} options per part, per the Lock first rule, and put them in report.locks.`] : []),
    ...(report.outcome !== "needs-input" ? [`outcome must be needs-input while the owner picks for ${ids} (got ${report.outcome}).`] : []),
  ];
}

function changedSinceBase(run: Run): string[] {
  const git = (...a: string[]) => Bun.spawnSync(["git", "-C", run.worktree, ...a]).stdout.toString();
  const base = run.base === "HEAD" ? readFileSync(join(turnDir(run.id, 1), "head"), "utf8").trim() : run.base;
  const committed = git("diff", "--name-only", `${base}...HEAD`).split("\n");
  const loose = git("status", "--porcelain", "--untracked-files=all").split("\n").map((l) => l.slice(3).replace(/^.* -> /, ""));
  return [...new Set([...committed, ...loose].map((f) => f.trim()).filter(Boolean))];
}

function uncheckedAsks(run: Run, dir: string, report: Report | null): string[] {
  if (!report || !existsSync(join(dir, "head"))) return [];
  if (run.locks.some(isOpen)) return lockProblems(run.locks, report, changedSinceBase(run));
  const ledger = report.outcome === "done" || report.outcome === "needs-approval" ? ledgerAsks(run, report) : [];
  if (report.outcome !== "done") return ledger;
  const names = (...range: string[]) => Bun.spawnSync(["git", "-C", run.worktree, "diff", "--name-only", "--diff-filter=d", ...range]).stdout.toString().split("\n").filter(Boolean);
  const base = run.base === "HEAD" ? readFileSync(join(turnDir(run.id, 1), "head"), "utf8").trim() : run.base;
  const ours = new Set(names(`${base}...HEAD`));
  const changed = names(readFileSync(join(dir, "head"), "utf8").trim(), "HEAD").filter((f) => ours.has(f));
  return CHECKS.flatMap((c) => {
    const files = c.tried(report, run) ? [] : changed.filter((f) => c.file.test(f) && !c.skip?.test(f) && !TEST_DATA.test(f));
    return files.length ? [c.ask(files.join(", "))] : [];
  }).concat(ledger, dir === turnDir(run.id, 1) ? taskAsks(run) : []);
}

const ABSOLUTE_MEDIA = /(?:^|[\s"'`(:=])(\/(?!\/)[^\s"'`,;(){}]+\.(?:png|jpe?g|webp|gif|mp4|webm|mov))\b/gi;

function proven(evidence: string): boolean {
  const text = evidence.trim();
  if (!text || text === "-") return false;
  return [...text.matchAll(ABSOLUTE_MEDIA)].map((m) => m[1] ?? "").filter((f) => !/\.\.\.|…/.test(f)).every((f) => existsSync(f));
}

export const judgedAsks = (run: Pick<Run, "asks">, report: Pick<Report, "ledger">) => ledgerRows(run, report).filter((r) => r.row?.result !== "waived").map((r) => r.ask);
const SETTLED: readonly Report["ledger"][number]["result"][] = ["pass", "waived"];

export function ledgerRows(run: Pick<Run, "asks">, report: Pick<Report, "ledger">) {
  const rows = new Map(report.ledger.map((r) => [askId(r.ask), r]));
  return run.asks.map((a) => ({ ask: a, row: rows.get(a.id) ?? null }));
}

function ledgerAsks(run: Run, report: Report): string[] {
  const rows = ledgerRows(run, report);
  const missing = rows.filter((r) => !r.row).map((r) => r.ask.id);
  const open = rows.flatMap((r) => (r.row && !SETTLED.includes(r.row.result) ? [`${r.ask.id} (${r.row.result})`] : []));
  const unproven = rows.filter((r) => r.row?.result === "pass" && !proven(r.row.evidence)).map((r) => r.ask.id);
  return [
    ...(missing.length ? [`The ledger has no row for ${missing.join(", ")}: check each on the real thing and add its row (ask, where, how, evidence, result).`] : []),
    ...(open.length ? [`outcome is ${report.outcome} but ${open.join(", ")} did not pass: make it pass and check again. When it truly cannot be checked, set outcome to needs-input with the reason. When the owner dropped that ask, set it to waived with the owner's words in evidence.`] : []),
    ...(unproven.length ? [`${unproven.join(", ")} says pass, but its evidence is empty or names a file that does not exist: give the path of a real image or recording, or the value you measured.`] : []),
  ];
}

function taskAsks(run: Run): string[] {
  const prompt = readFileSync(join(turnDir(run.id, 1), "prompt.md"), "utf8");
  if (!prompt.includes(PLAYBOOK_NAMED)) return [];
  const tasks = readTasks(join(HOME, ".claude/tasks"), run.session);
  const uses = readUses(transcript(run));
  const context = promptContext(prompt, run.kind, changedSinceBase(run), existsSync(join(run.worktree, VERIFY_SKILL, "SKILL.md")));
  if (!tasks.length) return [`${TASK_NONE} on this turn: create one TaskCreate item per playbook step, per the contract. Set the steps you did to completed, set the ones you will not do to completed with "skip: <reason>" in the description, and do what is still missing.`, ...skillAsks(context, tasks, uses)];
  const open = tasks.filter((t) => t.status !== "completed").map((t) => `#${t.id} ${t.subject}`);
  return [...(open.length ? [`${TASK_OPEN}: ${open.join(" | ")}. Finish them, or set them completed with "skip: <reason>" in the description.`] : []), ...skillAsks(context, tasks, uses)];
}

export function queueChecks(id: string) {
  const run = readRunFile(id);
  if (run.probe) return;
  const dir = turnDir(id, lastTurn(id));
  if (CHECK_MARKS.some((m) => existsSync(join(dir, m)))) return;
  const asks = uncheckedAsks(run, dir, parseTurn(dir).report);
  if (!asks.length) return;
  mkdirSync(queueDir(id), { recursive: true });
  writeFileSync(join(queueDir(id), `${Date.now()}-check.json`), JSON.stringify({ message: `${asks.join("\n")}\n${CHECK_END}`, approve: [], check: true }));
}

const CLAIM_STALE_MS = 60_000;

function claimTurn(id: string, n: number): boolean {
  const dir = turnDir(id, n);
  try {
    mkdirSync(dir);
    return true;
  } catch {
    if (existsSync(join(dir, "pid")) || Date.now() - statSync(dir).mtimeMs < CLAIM_STALE_MS) return false;
    rmSync(dir, { recursive: true });
    return claimTurn(id, n);
  }
}

export async function drain(id: string, endedTurn?: number, isClaimed = false, own: Queued[] = []) {
  const dir = queueDir(id);
  if (existsSync(join(runDir(id), "closed.md")) || (!existsSync(dir) && !own.length)) return;
  const n = lastTurn(id) + 1;
  if (endedTurn !== undefined && n !== endedTurn + 1) return;
  if (!isClaimed && !claimTurn(id, n)) return;
  const claimed = (existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith(".json")).sort().flatMap((f) => {
    const to = join(dir, `${f}.${process.pid}`);
    try {
      renameSync(join(dir, f), to);
      return [to];
    } catch {
      return [];
    }
  });
  if (!claimed.length && !own.length) return void rmSync(turnDir(id, n), { recursive: true });
  const items = claimed.length ? claimed.map((f) => Queued.parse(JSON.parse(readFileSync(f, "utf8")))) : own;
  stopVerifier(id, lastTurn(id));
  for (const f of claimed) rmSync(f);
  const approve = GATES.filter((g) => items.some((i) => i.approve.includes(g)));
  const prefix = approve.length ? approvedLine(approve) : "";
  const run = readRunFile(id);
  if (items.some((i) => i.check || i.clickCheck)) writeFileSync(join(turnDir(id, n), "check"), "");
  if (items.some((i) => i.sentBack)) writeFileSync(join(turnDir(id, n), SENT_BACK), "");
  const fix = items.some((i) => i.fix);
  if (fix || items.some((i) => !i.check && !i.clickCheck && !i.pick && !i.approve.length)) writeFileSync(join(turnDir(id, n), "touch"), fix ? FIX_MARK : "");
  await spawnTurn(run, n, [prefix + items.map((i) => i.message).join("\n\n"), lockNote(run.locks.filter(isOpen)), askList(run.asks)].filter(Boolean).join("\n\n"), approve);
}

const LOCKFILES = ["bun.lock", "bun.lockb", "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "pubspec.lock", "Cargo.lock", "go.sum"].map((f) => `:(exclude,glob)**/${f}`);

function verifiable(run: Run, n: number): Report | null {
  const dir = turnDir(run.id, n);
  if (run.isolated || !run.asks.length || run.locks.some(isOpen) || lastTurn(run.id) !== n || !existsSync(join(dir, "exit")) || existsSync(join(dir, VERIFY_FILE)) || existsSync(join(runDir(run.id), "closed.md"))) return null;
  const report = parseTurn(dir).report;
  return report && (report.outcome === "done" || report.outcome === "needs-approval") && !ledgerAsks(run, report).length ? report : null;
}

export function markVerify(id: string, n: number): void {
  if (verifiable(readRunFile(id), n)) writeFileSync(join(turnDir(id, n), VERIFY_PENDING), new Date().toISOString());
}

export function stopVerifier(id: string, n: number): void {
  const pidFile = join(turnDir(id, n), VERIFY_PID);
  if (!alive(pidFile)) return;
  try {
    process.kill(Number(readFileSync(pidFile, "utf8")));
  } catch {}
}

function startedByEngine(dir: string): boolean {
  const has = (mark: string) => existsSync(join(dir, mark));
  return isEngineTurn(readFileSync(join(dir, "prompt.md"), "utf8"), { check: CHECK_MARKS.some(has), touch: has("touch") });
}

function askedTurn(id: string, n: number): number {
  return n > 1 && startedByEngine(turnDir(id, n)) ? askedTurn(id, n - 1) : n;
}

function decisions(run: Run, n: number): string[] {
  return Array.from({ length: n - 1 }, (_, i) => i + 2).flatMap((turn) => {
    const dir = turnDir(run.id, turn);
    const file = join(dir, "prompt.md");
    if (!existsSync(file)) return [];
    const sent = readFileSync(file, "utf8");
    if (startedByEngine(dir)) return [];
    const said = withoutChecks(beforeAskList(sent)).trim();
    if (!said) return [];
    const { question = "", pending = "" } = readTurn(run, turn - 1).report ?? {};
    const open = [["The worker had asked", question], ["The worker had left open", pending]].filter(([, text]) => text && !/^\s*-?\s*$/.test(text));
    return [[...open.map(([label, text]) => `${label}: ${text?.replace(/\s+/g, " ")}`), `It was then told: ${said}`].join("\n")];
  });
}

const LANDS: readonly string[] = ["push", "shared-write"] satisfies Gate[];

async function returnFailed(id: string, n: number, verdict: Verdict): Promise<void> {
  const approved = readFileSync(join(turnDir(id, askedTurn(id, n)), "prompt.md"), "utf8").match(APPROVED)?.[1]?.split(", ") ?? [];
  if (existsSync(join(turnDir(id, n), SENT_BACK)) || approved.some((g) => LANDS.includes(g))) return;
  const message = sendBack(verdict);
  if (message) await drain(id, n, false, [{ message: `${message}\n${CHECK_END}`, approve: [], check: true, sentBack: true }]);
}

export async function verifyTurn(id: string, n: number): Promise<Verdict | null> {
  const run = readRunFile(id);
  const dir = turnDir(id, n);
  const report = verifiable(run, n);
  const done = () => {
    rmSync(join(dir, VERIFY_PID), { force: true });
    rmSync(join(dir, VERIFY_PENDING), { force: true });
  };
  if (!report) return done(), null;
  const git = (...a: string[]) => Bun.spawnSync(["git", "-C", run.worktree, ...a]).stdout.toString();
  const head = git("rev-parse", "HEAD").trim();
  const mayDiffer = [SENT_BACK, "touch"].some((mark) => existsSync(join(dir, mark)));
  const earlier = n > 1 && !mayDiffer ? readVerdict(turnDir(id, n - 1)) : null;
  if (earlier && earlier.head === head && !git("status", "--porcelain").trim()) {
    writeFileSync(join(dir, VERIFY_FILE), `${JSON.stringify({ ...earlier, carried: true }, null, 2)}\n`);
    return done(), earlier;
  }
  const base = run.base === "HEAD" ? readFileSync(join(turnDir(id, 1), "head"), "utf8").trim() : run.base;
  const from = git("merge-base", base, "HEAD").trim() || base;
  const input = join(dir, "verify-input");
  mkdirSync(input, { recursive: true });
  const diffFile = join(input, "diff.txt");
  const logFile = join(input, "log.txt");
  writeFileSync(diffFile, fencedFile(git("diff", from, "--", ".", ...LOCKFILES)));
  writeFileSync(logFile, fencedFile(git("log", "--stat", `${from}..HEAD`)));
  const tasteFile = join(ROOT, "profile", "taste.md");
  const taste = isUiKind(run.kind) && existsSync(tasteFile) ? tasteSection(readFileSync(tasteFile, "utf8")) : "";
  const asks = ledgerRows(run, report).filter((r) => r.row?.result !== "waived").map(({ ask, row }) => ({ ask, claim: row && { where: row.where, how: row.how, evidence: row.evidence } }));
  const hidden = new Set(run.secrets.map(secretEnv));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !hidden.has(k)));
  try {
    const verdict = await runVerifier({ kind: run.kind, asks, diffFile, logFile, taste, decisions: decisions(run, n) }, run.worktree, env, (pid, argv) => {
      writeFileSync(join(dir, VERIFY_PID), String(pid));
      writeFileSync(join(dir, VERIFY_COMMAND_FILE), `${JSON.stringify(argv)}\n`);
    });
    if (verdict && lastTurn(id) === n) {
      writeFileSync(join(dir, VERIFY_FILE), `${JSON.stringify({ ...verdict, head, carried: false }, null, 2)}\n`);
      await returnFailed(id, n, verdict);
    }
    return verdict;
  } finally {
    done();
  }
}

const AFTER_TURN_MS = VERIFY_MS + 5 * 60_000;

export async function waitFor(id: string): Promise<RunView> {
  while (readRun(id).status === "running") await Bun.sleep(3000);
  const n = lastTurn(id);
  const pidFile = join(turnDir(id, n), "pid");
  const until = alive(pidFile) && commandOf(Number(readFileSync(pidFile, "utf8"))).includes(id) ? Date.now() + AFTER_TURN_MS : 0;
  while (lastTurn(id) === n && alive(pidFile) && Date.now() < until) await Bun.sleep(1000);
  return lastTurn(id) === n ? readRun(id) : waitFor(id);
}

export async function close(id: string, opts: { discard: boolean; stop: boolean; take: boolean; dropUnmergedRemote?: boolean }): Promise<string> {
  const view = readRun(id);
  if (view.status === "closed") return tr("ปิดไปแล้ว", "Already closed");
  if (view.status === "running" && !opts.stop) throw new Error(tr("งานยังรันอยู่ (ใช้ --stop เพื่อหยุด)", "the run is still going (stop it with --stop)"));
  if (view.commits.length && !view.pushed && !opts.discard) throw new Error(tr(`มี ${view.commits.length} commit ยังไม่ push (ใช้ --discard เพื่อทิ้ง ซึ่งลบ branch บน remote ด้วย)`, `${view.commits.length} commit${view.commits.length === 1 ? "" : "s"} not pushed yet (--discard drops the work and deletes the remote branch too)`));
  claim(id, opts.take);
  stopVerifier(id, view.turn);
  await stopTurn(id);
  const stopped = await stopProcessesIn(view.worktree);
  const kept = await keepIgnored(view.repo, view.worktree, id);
  const head = (await $`git -C ${view.repo} rev-parse -q --verify ${`refs/heads/${view.branch}`}`.quiet().nothrow()).text().trim();
  const removed = !kept.failed && (await removeWorktree(view.repo, view.worktree));
  await $`git -C ${view.repo} branch -D ${view.branch}`.quiet().nothrow();
  rmSync(join(runDir(id), "hooks"), { recursive: true, force: true });
  const remote = await dropRemoteBranch(view.repo, view.branch, opts.dropUnmergedRemote ?? false);
  const holding = opts.discard && view.commits.length && head ? await $`git -C ${view.repo} for-each-ref --contains ${head} --count=1 refs/heads refs/remotes`.quiet().nothrow() : null;
  const dropped = holding !== null && holding.exitCode === 0 && holding.text().trim() === "";
  writeFileSync(join(runDir(id), "closed.md"), `closed ${new Date().toISOString()} · ${view.commits.length} commits · pushed ${view.pushed} · discard ${opts.discard} · dropped ${dropped}\n`);
  const swept = (await sweepWorktrees(view.repo, view.agent, view.base).catch(() => [])).length;
  const adopted = (() => {
    try {
      return adoptAttachments(false).map((d) => tr(`เขียนโน้ตให้ไฟล์แนบ notes/${d}/`, `wrote a note for the attachments in notes/${d}/`));
    } catch (e) {
      return [tr(`เขียนโน้ตให้ไฟล์แนบไม่ได้: ${e instanceof Error ? e.message : String(e)}`, `could not write a note for the attachments: ${e instanceof Error ? e.message : String(e)}`)];
    }
  })();
  const note = noteOf(briefOf(id));
  return [
    removed
      ? tr(`ปิด ${id} · ลบ worktree + branch local`, `Closed ${id} · removed the worktree and the local branch`)
      : kept.failed
        ? tr(`ปิด ${id} · ลบ branch local`, `Closed ${id} · removed the local branch`)
        : tr(`ปิด ${id} · ลบ branch local แล้ว แต่ลบโฟลเดอร์ worktree ${view.worktree} ไม่ได้: ยังกิน disk อยู่`, `Closed ${id} · removed the local branch, but could not remove the worktree folder ${view.worktree}: it still takes disk space`),
    ...keptLines(kept, view.worktree),
    ...(remote ? [remote] : []),
    ...(stopped ? [tr(`หยุด process ที่ค้าง ${stopped} ตัว`, `stopped ${stopped} ${stopped === 1 ? "leftover process" : "leftover processes"}`)] : []),
    ...(swept ? [tr(`ลบ worktree ที่ค้างอยู่ ${swept} อัน (งานอยู่ใน branch แล้ว)`, `removed ${swept} leftover worktree${swept === 1 ? "" : "s"} (the work is already in a branch)`)] : []),
    ...adopted,
    ...(note && isNote(note) ? [tr(`เพิ่มใน ## Story ของ notes/${note}: - ${new Date().toLocaleDateString("sv-SE")} <ได้อะไร> · ${id}`, `add to ## Story in notes/${note}: - ${new Date().toLocaleDateString("sv-SE")} <what came of it> · ${id}`)] : []),
  ].join(" · ");
}

async function stopTurn(id: string): Promise<void> {
  const n = lastTurn(id);
  const pidFile = join(turnDir(id, n), "pid");
  if (!alive(pidFile)) return;
  const pid = Number(readFileSync(pidFile, "utf8"));
  if (existsSync(join(turnDir(id, n), "exit")) && !commandOf(pid).includes(id)) return;
  await stopWithChildren(pid);
  for (let i = 0; i < 40 && alive(pidFile); i++) await Bun.sleep(50);
  if (lastTurn(id) !== n) await stopTurn(id);
}

export async function waitProbe(id: string, ms: number): Promise<{ view: RunView; timedOut: boolean }> {
  const pid = join(turnDir(id, 1), "pid");
  const until = Date.now() + ms;
  while (alive(pid) && Date.now() < until) await Bun.sleep(1000);
  return { view: readRun(id), timedOut: alive(pid) };
}

export async function discardProbe(id: string): Promise<void> {
  if (!existsSync(join(runDir(id), "run.json"))) return;
  const view = readRun(id);
  if (!view.probe) throw new Error(`${id} is not a doctor probe`);
  const pidFile = join(turnDir(id, view.turn), "pid");
  const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : 0;
  if (Number.isInteger(pid) && pid > 1 && commandOf(pid).includes(view.worktree)) await stopGroup(pid);
  rmSync(runDir(id), { recursive: true, force: true });
  rmSync(join(HOME, ".claude/tasks", view.session), { recursive: true, force: true });
}

const PROBE_START_MS = 60_000;

export async function discardStaleProbes(olderThanMs: number, now = Date.now()): Promise<string[]> {
  if (!existsSync(RUNS)) return [];
  const repos: string[] = [];
  for (const id of readdirSync(RUNS).filter(isProbeDir)) {
    const run = readRunFile(id);
    try {
      const view = readRun(id);
      const age = now - Date.parse(view.startedAt);
      if (age <= olderThanMs && (age <= PROBE_START_MS || alive(join(turnDir(id, view.turn), "pid")))) continue;
      await discardProbe(id);
    } catch {
      rmSync(runDir(id), { recursive: true, force: true });
      rmSync(join(HOME, ".claude/tasks", run.session), { recursive: true, force: true });
    }
    repos.push(run.repo);
  }
  return repos;
}

const ADOPT_TITLE_SLUGS = 3;

function runText(id: string): string {
  const dir = runDir(id);
  const turns = readdirSync(dir).filter((d) => /^turn-\d+$/.test(d)).map((d) => join(dir, d, "prompt.md"));
  const queued = existsSync(join(dir, "queue")) ? readdirSync(join(dir, "queue")).map((f) => join(dir, "queue", f)) : [];
  return [...turns, ...queued]
    .map((f) => {
      try {
        return readFileSync(f, "utf8");
      } catch {
        return "";
      }
    })
    .join("\n");
}

const filesIn = (dir: string): number => readdirSync(dir, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? filesIn(join(dir, e.name)) : 1), 0);

export function adoptAttachments(dry: boolean): string[] {
  const { orphans } = readNotes();
  if (!orphans.length || !existsSync(RUNS)) return [];
  const users = new Map<string, { run: Run; closed: boolean }[]>(orphans.map((o) => [o, []]));
  for (const id of readdirSync(RUNS)) {
    if (!existsSync(join(runDir(id), "run.json"))) continue;
    const text = runText(id).replaceAll("\\", "/");
    const named = orphans.filter((d) => text.includes(`notes/${d}/`));
    if (!named.length) continue;
    let run: Run;
    try {
      run = readRunFile(id);
    } catch {
      continue;
    }
    for (const d of named) users.get(d)!.push({ run, closed: existsSync(join(runDir(id), "closed.md")) });
  }
  const notes = readdirSync(NOTES_DIR).filter((f) => f.endsWith(".md"));
  const adopted: string[] = [];
  for (const [dir, runs] of users) {
    if (!runs.some((r) => r.closed)) continue;
    if (dry) {
      adopted.push(dir);
      continue;
    }
    runs.sort((a, b) => a.run.startedAt.localeCompare(b.run.startedAt));
    const projects = [...new Set(runs.map((r) => r.run.project))];
    const slugs = runs.map((r) => r.run.slug);
    const more = slugs.length > ADOPT_TITLE_SLUGS ? tr(` และอีก ${slugs.length - ADOPT_TITLE_SLUGS} งาน`, ` and ${slugs.length - ADOPT_TITLE_SLUGS} more`) : "";
    const mentioned = notes.filter((f) => readFileSync(join(NOTES_DIR, f), "utf8").includes(`notes/${dir}/`));
    const files = filesIn(join(NOTES_DIR, dir));
    const body = [
      "---",
      "kind: fact",
      "status: done",
      ...(projects.length === 1 ? [`project: ${projects[0]}`] : []),
      "---",
      tr(`# ไฟล์แนบจากงาน ${projects.join(", ")}: ${slugs.slice(0, ADOPT_TITLE_SLUGS).join(", ")}${more}`, `# Attachments from ${projects.join(", ")}: ${slugs.slice(0, ADOPT_TITLE_SLUGS).join(", ")}${more}`),
      "",
      tr(`${files} ไฟล์ใน notes/${dir}/ ที่งานเหล่านี้ใช้ โน้ตนี้เขียนตอนปิดงาน เพราะโฟลเดอร์ยังไม่มีโน้ตชื่อเดียวกัน`, `${files} file${files === 1 ? "" : "s"} in notes/${dir}/ used by these runs. This note was written when a run closed, because the folder had no note of the same name.`),
      "",
      tr("งานที่อ้างถึง:", "Runs that use it:"),
      ...runs.map((r) => `- ${r.run.id}${r.run.kind ? ` · ${r.run.kind}` : ""} · ${r.closed ? tr("ปิดแล้ว", "closed") : tr("ยังเปิด", "open")}`),
      ...(mentioned.length ? ["", tr("โน้ตที่อ้างถึง:", "Notes that mention it:"), ...mentioned.map((f) => `- notes/${f}`)] : []),
      "",
    ].join("\n");
    try {
      writeFileSync(join(NOTES_DIR, `${dir}.md`), body, { flag: "wx" });
      adopted.push(dir);
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    }
  }
  return adopted;
}

export const REGENERABLE = ["node_modules", ".next", "dist", ".turbo", "build", ".dart_tool", ".svelte-kit", ".nuxt", ".parcel-cache"];
const THROWAWAY = new Set([
  ...REGENERABLE,
  ".DS_Store",
  ".twin-scratch",
  ".venv",
  "venv",
  "__pycache__",
  "target",
  "coverage",
  "test-results",
  "playwright-report",
  ".vercel",
  ".expo",
  "Pods",
  ".gradle",
  ".cache",
  ".eslintcache",
  ".astro",
  ".vite",
  "next-env.d.ts",
]);
const KEPT = ".twin-kept";

function excludeIn(repo: string, entry: string) {
  const exclude = join(repo, ".git/info/exclude");
  if (existsSync(exclude) && !readFileSync(exclude, "utf8").split("\n").includes(entry)) writeFileSync(exclude, `${readFileSync(exclude, "utf8").trimEnd()}\n${entry}\n`);
}

const present = (path: string) => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

const sameFile = (a: string, b: string) => {
  const [x, y] = [lstatSync(a), lstatSync(b)];
  return x.isFile() && y.isFile() && x.size === y.size && readFileSync(a).equals(readFileSync(b));
};

function keepable(worktree: string, rel: string): string[] {
  const name = basename(rel);
  if (THROWAWAY.has(name) || name.endsWith(".tsbuildinfo") || rel === ".claude/worktrees") return [];
  const path = join(worktree, rel);
  if (!present(path)) return [];
  if (!lstatSync(path).isDirectory()) return [rel];
  const children = readdirSync(path);
  return children.includes(".git") ? [] : children.flatMap((c) => keepable(worktree, join(rel, c)));
}

function moveTo(from: string, to: string): boolean {
  try {
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
    return true;
  } catch {
    return false;
  }
}

type Kept = { home: number; aside: number; failed: number; asideDir: string };

async function keepIgnored(repo: string, worktree: string, label: string): Promise<Kept> {
  const asideDir = `${KEPT}/${label}`;
  const kept: Kept = { home: 0, aside: 0, failed: 0, asideDir };
  if (!existsSync(worktree)) return kept;
  const listed = await $`git -C ${worktree} ls-files -z --others --ignored --exclude-standard --directory`.quiet().nothrow();
  if (listed.exitCode !== 0) return kept;
  const entries = listed.stdout.toString().split("\0").map((e) => e.replace(/\/$/, "")).filter(Boolean);
  const tops = entries.filter((e) => !entries.some((parent) => e.startsWith(`${parent}/`)));
  const files = tops.flatMap((e) => keepable(worktree, e));
  if (!files.length) return kept;
  const checked = await $`git -C ${repo} check-ignore -z --no-index --stdin < ${Buffer.from(files.join("\0"))}`.quiet().nothrow();
  const ignoredHome = new Set(checked.stdout.toString().split("\0").filter(Boolean));
  for (const f of files) {
    const from = join(worktree, f);
    const home = join(repo, f);
    if (present(home) && (sameFile(from, home) || (!f.includes("/") && f.startsWith(".env")))) continue;
    if (ignoredHome.has(f) && !present(home) && moveTo(from, home)) kept.home++;
    else if (moveTo(from, join(repo, asideDir, f))) kept.aside++;
    else kept.failed++;
  }
  if (kept.aside) excludeIn(repo, `${KEPT}/`);
  return kept;
}

export async function removeWorktree(repo: string, worktree: string): Promise<boolean> {
  if (existsSync(worktree)) await $`chmod -R u+w ${worktree}`.quiet().nothrow();
  await $`git -C ${repo} worktree remove --force ${worktree}`.quiet().nothrow();
  return !existsSync(worktree);
}

function keptLines(k: Kept, worktree: string): string[] {
  return [
    ...(k.home ? [tr(`เก็บไฟล์ที่ git ไม่ track ${k.home} ไฟล์ไว้ใน checkout หลัก`, `kept ${k.home} untracked file${k.home === 1 ? "" : "s"} in the main checkout`)] : []),
    ...(k.aside ? [tr(`อีก ${k.aside} ไฟล์ชื่อชนกันหรือ checkout หลักไม่ ignore จึงเก็บไว้ที่ ${k.asideDir}`, `put ${k.aside} file${k.aside === 1 ? "" : "s"} in ${k.asideDir}, because the name is taken or the main checkout does not ignore it`)] : []),
    ...(k.failed ? [tr(`ย้ายไม่ได้ ${k.failed} ไฟล์ จึงยังไม่ลบ worktree ${worktree}`, `could not move ${k.failed} file${k.failed === 1 ? "" : "s"}, so the worktree ${worktree} stays`)] : []),
  ];
}

export const MERGE_TARGETS = ["develop", "uat", "sit", "sit-2", "main", "master"];
const TRUNKS = ["develop", "main", "master"];

export async function mergedInto(repo: string, ref: string, targets = MERGE_TARGETS): Promise<string | null> {
  for (const t of targets)
    if ((await $`git -C ${repo} merge-base --is-ancestor ${ref} ${`refs/remotes/origin/${t}`}`.quiet().nothrow()).exitCode === 0) return t;
  return null;
}

export async function landedOnTrunk(repo: string, ref: string): Promise<string | null> {
  const head = (await $`git -C ${repo} symbolic-ref -q --short refs/remotes/origin/HEAD`.quiet().nothrow()).text().trim().replace(/^origin\//, "");
  return mergedInto(repo, ref, [...new Set([...(head ? [head] : []), ...TRUNKS])]);
}

export async function fetchOrigin(repo: string): Promise<boolean> {
  return (await $`git -C ${repo} fetch -q --prune origin`.quiet().nothrow()).exitCode === 0;
}

export async function deleteRemoteBranch(repo: string, branch: string): Promise<string | null> {
  const sha = (await $`git -C ${repo} rev-parse -q --verify ${`refs/remotes/origin/${branch}`}`.quiet().nothrow()).text().trim();
  if (!sha) return null;
  const r = await $`git -C ${repo} push -q ${`--force-with-lease=refs/heads/${branch}:${sha}`} origin ${`:refs/heads/${branch}`}`.quiet().nothrow();
  if (r.exitCode === 0) return null;
  const lines = r.stderr.toString().split("\n").map((l) => l.trim()).filter(Boolean);
  return lines.find((l) => /^remote: \S/.test(l) && !/^remote: *$/.test(l))?.replace(/^remote: */, "") ?? lines.pop() ?? tr("push ไม่ผ่าน", "the push failed");
}

async function dropRemoteBranch(repo: string, branch: string, dropUnmerged: boolean): Promise<string | null> {
  const fetched = await fetchOrigin(repo);
  const ref = `refs/remotes/origin/${branch}`;
  if ((await $`git -C ${repo} rev-parse -q --verify ${ref}`.quiet().nothrow()).exitCode !== 0) return null;
  if (!fetched) return tr("branch บน remote ยังอยู่ (fetch ไม่ได้ จึงยังไม่ลบ)", "the remote branch stays (could not fetch, so it was not deleted)");
  const into = await landedOnTrunk(repo, ref);
  if (!into && !dropUnmerged) return tr("branch บน remote ยังอยู่ (ยังไม่ merge เข้า develop/main)", "the remote branch stays (not merged into develop/main yet)");
  const failed = await deleteRemoteBranch(repo, branch);
  if (failed) return tr(`ลบ branch บน remote ไม่ได้: ${failed}`, `could not delete the remote branch: ${failed}`);
  return tr(`ลบ branch บน remote แล้ว${into ? ` (merge เข้า ${into} แล้ว)` : ""}`, `deleted the remote branch${into ? ` (merged into ${into})` : ""}`);
}

const isClaude = (command: string) => /(^|\/)claude$/.test(command.split(/\s+/)[0] ?? "") || /\/claude\.app\//i.test(command);

const fromLsof = (path: string) =>
  Buffer.from(path.replace(/\\x([0-9a-f]{2})|\\\\/g, (_, hex?: string) => (hex ? String.fromCharCode(parseInt(hex, 16)) : "\\")), "latin1").toString().replace(/ \(deleted\)$/, "");

export async function processesByFolder(): Promise<{ pid: number; cwd: string; command: string }[]> {
  const lsof = Bun.which("lsof") ?? ["/usr/sbin/lsof", "/usr/bin/lsof"].find((p) => existsSync(p));
  if (!lsof) return [];
  const cwds = new Map<number, string>();
  let pid = 0;
  for (const line of (await $`${lsof} -w -d cwd -Fpn`.env({ ...process.env, LC_ALL: "C" }).quiet().nothrow()).text().split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n") && pid) cwds.set(pid, fromLsof(line.slice(1)));
  }
  return (await $`ps -axo pid=,command=`.quiet().nothrow()).text().split("\n").flatMap((line) => {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    const pid = Number(m?.[1]);
    const command = m?.[2] ?? "";
    const cwd = cwds.get(pid);
    return !cwd || isClaude(command) || pid === process.pid || pid === process.ppid ? [] : [{ pid, cwd, command }];
  });
}

export function stopProcess(pid: number): void {
  try {
    process.kill(pid);
  } catch {}
}

export async function stopProcessesIn(dir: string): Promise<number> {
  const prefixes = [...new Set([dir, real(dir) ?? dir, dir.replace(/^\/private\//, "/")].map((p) => `${p.replace(/\/$/, "")}/`))];
  const belongs = (p: { cwd: string; command: string }) => prefixes.some((prefix) => `${p.cwd}/`.startsWith(prefix) || (p.cwd === "/" && p.command.includes(prefix)));
  const inside = (await processesByFolder()).filter(belongs);
  for (const p of inside) stopProcess(p.pid);
  return inside.length;
}

const real = (p: string) => (existsSync(p) ? realpathSync(p) : null);
const FRESH_MS = 10 * 60_000;

const isProbeDir = (id: string) => {
  try {
    return RunFile.safeParse(JSON.parse(readFileSync(join(runDir(id), "run.json"), "utf8"))).data?.probe === true;
  } catch {
    return false;
  }
};

export function runsReadable(runs: RunView[] = listRuns()): boolean {
  if (!existsSync(RUNS)) return runs.length === 0;
  const ids = new Set(runs.map((r) => r.id));
  const dirs = readdirSync(RUNS).filter((d) => existsSync(join(RUNS, d, "run.json")) && !isProbeDir(d));
  return dirs.length === ids.size && dirs.every((d) => ids.has(d));
}

export async function sweepWorktrees(repoPath: string, agent: string, base: string | null, dry = false, runs: RunView[] = listRuns(), sessions?: string[] | null): Promise<string[]> {
  const repo = real(repoPath);
  if (!repo) return [];
  if (!runsReadable(runs) || runs.some((r) => r.status !== "closed" && real(r.repo) === repo)) return [];
  const live = sessions === undefined ? liveSessionCwds() : sessions;
  const owned = new Set(runs.map((r) => real(r.worktree) ?? r.worktree));
  const root = join(repo, ".claude/worktrees");
  const list = (await $`git -C ${repo} worktree list --porcelain`.quiet().nothrow()).stdout.toString();
  const swept: string[] = [];
  for (const block of list.split("\n\n")) {
    const path = real(block.match(/^worktree (.+)$/m)?.[1] ?? "");
    const branch = block.match(/^branch refs\/heads\/(.+)$/m)?.[1];
    const head = block.match(/^HEAD ([0-9a-f]+)$/m)?.[1];
    const detached = /^detached$/m.test(block) && !!path && basename(path).startsWith(`${agent}-`);
    if (!path || !(branch?.startsWith(`${agent}/`) || detached) || !inside(root, path) || owned.has(path)) continue;
    if (existsSync(join(path, ".twin-scratch")) && readdirSync(join(path, ".twin-scratch")).length) continue;
    if (hasLiveSession(path, live) || Date.now() - statSync(path).mtimeMs < FRESH_MS) continue;
    const kept = branch
      ? base
        ? (await $`git -C ${repo} merge-base --is-ancestor ${branch} ${base}`.quiet().nothrow()).exitCode === 0
        : (await mergedInto(repo, `refs/heads/${branch}`)) !== null
      : !!head && (await $`git -C ${repo} for-each-ref --contains ${head} --count=1 refs/heads refs/remotes`.quiet().nothrow()).text().trim() !== "";
    const status = await $`git -C ${path} status --porcelain`.quiet().nothrow();
    if (!kept || status.exitCode !== 0 || status.text().trim() !== "") continue;
    if (!dry) {
      await stopProcessesIn(path);
      if ((await keepIgnored(repo, path, basename(path))).failed) continue;
      if (!(await removeWorktree(repo, path))) continue;
      if (branch) await $`git -C ${repo} branch -D ${branch}`.quiet().nothrow();
    }
    swept.push(basename(path));
  }
  return swept;
}

const REPORT_WORDS = {
  th: {
    asks: "ทีละข้อ", pass: "ผ่าน", noRow: "ไม่มีแถว", rounds: "รอบ", isIn: "อยู่ใน", notIn: "ยังไม่ลง", handling: "จัดการอยู่", latest: "ล่าสุด", asksFor: "ขออนุมัติ",
    did: "ทำแล้ว", pending: "ค้าง", discovered: "ค้นพบ", verified: "ตรวจ", clicked: "กดแล้ว", tried: "ลองแล้ว", design: "ตามแบบ", same: "ตรง", stills: "ภาพเทียบ",
    differs: "ไม่ตรงแบบ", notPossible: "ทำตามแบบไม่ได้", review: "รีวิว", removed: "หายไปจากของเดิม", ideas: "ต่อยอดได้", question: "ถาม",
    lock: "ล็อก", skipped: "เจ้าของให้ข้าม", approved: "อนุมัติแล้ว", waits: "รอเจ้าของเลือก", option: "แบบ", stopped: "ถูกหยุดกลางทาง ส่ง followup เพื่อทำต่อ",
    unpicked: (outcome: string) => `ยังมีล็อกที่เจ้าของยังไม่เลือก แต่ worker รายงาน ${outcome}: ห้าม ship ส่ง followup ให้ทำแบบให้เลือกก่อน`,
  },
  en: {
    asks: "Item by item", pass: "pass", noRow: "no row", rounds: "rounds", isIn: "in", notIn: "not yet in", handling: "is handling it", latest: "Latest", asksFor: "asks to approve",
    did: "Did", pending: "Pending", discovered: "Found", verified: "Checked", clicked: "Clicked", tried: "Tried", design: "Against the design", same: "same", stills: "side by side",
    differs: "Differs from the design", notPossible: "Cannot follow the design", review: "Review", removed: "Gone from the old version", ideas: "Could come next", question: "Question",
    lock: "Lock", skipped: "skipped by the owner", approved: "approved", waits: "waits for the owner to pick", option: "option", stopped: "stopped midway; send a followup to carry on",
    unpicked: (outcome: string) => `the owner has not picked every lock, but the worker reports ${outcome}: do not ship; send a followup to make the options first`,
  },
} satisfies Record<Lang, Record<string, string | ((outcome: string) => string)>>;
type ReportWords = (typeof REPORT_WORDS)[Lang];

function ledgerLines(v: RunView, r: Report): string[] {
  const w = REPORT_WORDS[v.lang];
  const rows = ledgerRows(v, r);
  if (!rows.length) return [];
  const open = rows.filter((x) => x.row?.result !== "pass");
  return [
    `  ${w.asks}: ${rows.length - open.length}/${rows.length} ${w.pass}`,
    ...open.map((x) => `  ${x.ask.id} ${x.row ? `${x.row.result}: ${x.row.where} · ${x.row.evidence}` : w.noRow} (${x.ask.text})`),
  ];
}

function reviewLine(review: Report["review"], w: ReportWords): string {
  const tagged = (tag: (typeof FINDING_TAGS)[number]) => review.findings.filter((f) => f.tag === tag);
  const important = tagged("important");
  const open = important.filter((f) => f.resolution === "open");
  return [`${review.rounds} ${w.rounds}`, `important ${important.length}${open.length ? ` (${w.pending} ${open.map((f) => `${f.class} @ ${f.where}`).join(", ")})` : ""}`, `nit ${tagged("nit").length}`, `pre-existing ${tagged("pre-existing").length}`].join(" · ");
}

export function describe(v: RunView): string {
  const w = REPORT_WORDS[v.lang];
  const head = `${v.id} · ${v.status} · turn ${v.turn} · ${v.commits.length} commits${v.pushed ? " · pushed" : ""}${v.landing.in ? ` · ${w.isIn} ${v.landing.in}` : ""}${v.landing.next ? ` · ${w.notIn} ${v.landing.next}` : ""}${v.handling ? ` · ${v.agent} ${w.handling}: ${v.handling}` : ""}`;
  if (v.status === "running") return `${head}\n  ${w.latest}: ${lastWords(v) ?? "-"}`;
  if (v.report) {
    const r = v.report;
    return [
      `${head} · ${r.outcome}${r.gates_requested.length ? ` · ${w.asksFor}: ${r.gates_requested.join(",")}` : ""}`,
      `  ${w.did}: ${r.did}`,
      `  ${w.pending}: ${r.pending}`,
      `  ${w.discovered}: ${r.discovered}`,
      `  ${w.verified}: ${r.verified}`,
      ...(r.clicked.length ? [`  ${w.clicked}: ${r.clicked.map((c) => `${c.what} @ ${c.where} → ${c.result}`).join(" | ")}`] : []),
      ...(r.inputs_tried.length ? [`  ${w.tried}: ${r.inputs_tried.map((c) => `${c.input} → ${c.result}`).join(" | ")}`] : []),
      ...(r.design.length ? [`  ${w.design}: ${r.design.filter((d) => d.match === "same").length}/${r.design.length} ${w.same} · ${w.stills}: ${r.design.map((d) => d.image).join(" | ")}`] : []),
      ...r.design.filter((d) => d.match !== "same").map((d) => `  ${d.match === "differs" ? w.differs : w.notPossible}: ${d.part} → ${d.why}`),
      ...ledgerLines(v, r),
      ...verdictLines(judgedAsks(v, r), v.verify, v.verifying, v.lang).map((l) => `  ${l}`),
      ...(r.review.rounds ? [`  ${w.review}: ${reviewLine(r.review, w)}`] : []),
      ...(r.removed.length ? [`  ${w.removed}: ${r.removed.join(" | ")}`] : []),
      ...(r.ideas.length ? [`  ${w.ideas}: ${r.ideas.join(" | ")}`] : []),
      ...(r.outcome !== "needs-input" && v.locks.some(isOpen) ? [`  ⚠ ${w.unpicked(r.outcome)}`] : []),
      ...v.locks.flatMap((l) => {
        if (l.waived) return [`  ${w.lock} ${l.id} ${l.part}: ${w.skipped}`];
        if (l.approved.length) return [`  ${w.lock} ${l.id} ${l.part}: ${w.approved} ${l.approved.join(", ")}`];
        const options = r.locks.find((x) => askId(x.lock) === l.id)?.options ?? [];
        return [`  ${w.lock} ${l.id} ${l.part}: ${w.waits} (followup ${v.id} --pick ${l.id}=<${w.option}>)`, ...options.map((o) => `    ${o.name}: ${o.file} · ${o.why}`)];
      }),
      ...(r.question ? [`  ${w.question}: ${r.question}`] : []),
      ...(v.commits.length ? [`  commits: ${v.commits.join(" | ")}`] : []),
      `  worktree: ${v.worktree} · takeover: cd ${v.worktree} && claude --resume ${v.session}`,
    ].join("\n");
  }
  if (v.stop) return `${head} · ${w.stopped}`;
  return v.rawResult ? `${head} · unparsed\n  ${v.rawResult.slice(0, 500)}` : head;
}

export async function notifyDone(id: string) {
  const v = readRun(id);
  if (v.status === "running" || v.isolated) return;
  const what = v.report ? (v.report.outcome === "needs-approval" ? `${REPORT_WORDS[v.lang].asksFor}: ${v.report.gates_requested.join(",")}` : v.report.outcome) : "unparsed";
  await notify(v.agent, `${v.project}/${v.slug}: ${what}`);
}
