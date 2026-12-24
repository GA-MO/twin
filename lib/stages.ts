import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { z } from "zod";
import { activeTrials, RELEASED, TRIALS, TRUNK } from "./landing.ts";
import type { StoryLine } from "./note-shape.ts";
import { ROOT } from "./profile.ts";

export const STAGES_FILE = join(ROOT, "profile/stages.json");

const Stop = z.strictObject({ name: z.string().trim().min(1).max(40), branch: z.string().regex(/^[A-Za-z0-9][\w./*-]*$/).optional() });
const Routes = z.record(z.string(), z.array(Stop).min(1).max(8));

export type Stop = z.infer<typeof Stop>;
export type Build = "passed" | "failed" | "running";
export type Stage = { name: string; state: "full" | "in" | "failed" | "off"; build: Build | null; checked: string | null; needsCheck: boolean; isSkipped: boolean };
export type Held = { branch: string; tip: string };
export type Reach = { held: Held | null; build: Build | null };

export function readRoutes(): { routes: Record<string, Stop[]>; problem: string | null } {
  if (!existsSync(STAGES_FILE)) return { routes: {}, problem: null };
  try {
    return { routes: Routes.parse(JSON.parse(readFileSync(STAGES_FILE, "utf8"))), problem: null };
  } catch (e) {
    return { routes: {}, problem: e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : e instanceof Error ? e.message : String(e) };
  }
}

const SHORT = /^(uat|sit|qa)(-\d+)?$/;
const nameOf = (branch: string) => (SHORT.test(branch) ? branch.toUpperCase() : `${branch[0]!.toUpperCase()}${branch.slice(1)}`);

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function stagesOf(route: Stop[], reach: Reach[], story: StoryLine[]): Stage[] {
  const said = story.slice(0, story.findIndex((e) => e.commits.length) + 1);
  const marked = (stop: Stop, kinds: string[]) => said.find((e) => e.mark && kinds.includes(e.mark.kind) && (same(e.mark.stage, stop.name) || same(e.mark.stage, stop.branch ?? stop.name)))?.date ?? null;
  const isIn = route.map((stop, i) => (stop.branch ? reach[i]!.held !== null : marked(stop, ["on", "checked"]) !== null));
  return route.map((stop, i): Stage => {
    const checked = marked(stop, ["checked"]);
    const build = isIn[i] ? (reach[i]?.build ?? null) : null;
    const needsCheck = stop.branch !== TRUNK;
    const state = !isIn[i] ? "off" : build === "failed" ? "failed" : build === "running" || (needsCheck && !checked) ? "in" : "full";
    return { name: stop.name, state, build, checked: isIn[i] ? checked : null, needsCheck, isSkipped: !isIn[i] && isIn.includes(true, i) };
  });
}

async function out(cmd: string[], cwd: string): Promise<string | null> {
  try {
    const run = Bun.spawn(cmd, { cwd, stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 15_000 });
    const text = await new Response(run.stdout).text();
    return (await run.exited) === 0 ? text.trim() : null;
  } catch {
    return null;
  }
}

const matches = (pattern: string, branch: string) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*")}$`).test(branch);

const rootOf = async (repo: string) => ((await out(["git", "for-each-ref", "--count=1", "refs/remotes/origin"], repo)) ? "refs/remotes/origin/" : "refs/heads/");

export async function usualRoute(repo: string): Promise<Stop[]> {
  const root = await rootOf(repo);
  const head = (await out(["git", "symbolic-ref", "-q", `${root}HEAD`], repo))?.slice(root.length);
  const known = [...new Set([TRUNK, ...TRIALS, ...RELEASED, ...(head ? [head] : [])])];
  const refs = ((await out(["git", "for-each-ref", "--format=%(refname) %(committerdate:unix)", ...known.map((n) => root + n)], repo)) ?? "").split("\n").filter(Boolean);
  const times = new Map(refs.map((r) => r.slice(root.length).split(" ")).map(([name = "", at]) => [name, Number(at)]));
  const present = known.filter((n) => times.has(n));
  const last = head && head !== TRUNK && !TRIALS.includes(head) && times.has(head) ? head : RELEASED.find((n) => times.has(n));
  const trials = present.filter((n) => TRIALS.includes(n));
  const newest = times.get(TRUNK);
  const missing = async (name: string) => ({ name, missing: ((await out(["git", "log", "--format=%ct", `${root}${name}..${root}${TRUNK}`], repo)) ?? "").split("\n").filter(Boolean).map(Number) });
  const active = newest === undefined ? trials : activeTrials(newest, await Promise.all(trials.map(missing)));
  return [...(newest === undefined ? [] : [TRUNK]), ...active, ...(last ? [last] : [])].map((branch) => ({ name: nameOf(branch), branch }));
}

export type Found = { commits: string[]; lost: string[]; held: (Held | null)[] };

export async function branchesWith(repo: string, route: Stop[], commits: string[]): Promise<Found | null> {
  const isHere = await Promise.all(commits.map(async (c) => (await out(["git", "cat-file", "-e", `${c}^{commit}`], repo)) !== null));
  const here = commits.filter((_, i) => isHere[i]);
  if (!here.length) return null;
  const root = await rootOf(repo);
  const refs = route.flatMap((s) => (s.branch ? [`${root}${s.branch}`] : []));
  const answers = refs.length ? await Promise.all(here.map((c) => out(["git", "for-each-ref", "--contains", c, "--sort=-committerdate", "--format=%(refname) %(objectname)", ...refs], repo))) : here.map(() => "");
  if (answers.includes(null)) return null;
  const holding = answers.map((a) =>
    (a ?? "")
      .split("\n")
      .filter(Boolean)
      .map((r) => r.slice(root.length).split(" "))
      .map(([branch = "", tip = ""]): Held => ({ branch, tip })),
  );
  const held = route.map(({ branch }) => (branch && holding[0]!.find((h) => matches(branch, h.branch) && holding.every((all) => all.some((o) => o.branch === h.branch)))) || null);
  return { commits: here, lost: commits.filter((_, i) => !isHere[i]), held };
}

const GitlabRuns = z.array(z.object({ status: z.string() }));
const GithubRuns = z.object({ check_runs: z.array(z.object({ status: z.string(), conclusion: z.string().nullable() })) });
const FINE = ["success", "neutral", "skipped"];
const BROKEN = ["failure", "timed_out", "startup_failure"];
const GITLAB: Record<string, Build> = { success: "passed", failed: "failed", running: "running", pending: "running", created: "running", preparing: "running", waiting_for_resource: "running", manual: "passed" };

export function buildOf(host: "gitlab" | "github", raw: string): Build | null {
  try {
    if (host === "gitlab") return GITLAB[GitlabRuns.parse(JSON.parse(raw))[0]?.status ?? ""] ?? null;
    const runs = GithubRuns.parse(JSON.parse(raw)).check_runs;
    if (!runs.length) return null;
    if (runs.some((r) => r.status !== "completed")) return "running";
    if (runs.some((r) => BROKEN.includes(r.conclusion ?? ""))) return "failed";
    return runs.every((r) => FINE.includes(r.conclusion ?? "")) ? "passed" : null;
  } catch {
    return null;
  }
}

export async function lastBuild(repo: string, { branch, tip }: Held): Promise<Build | null> {
  const url = await out(["git", "remote", "get-url", "origin"], repo);
  const [, host = "", path = ""] = url?.match(/^(?:git@|ssh:\/\/git@|https?:\/\/(?:[^@/]*@)?)([^:/]+)[:/](.+?)(?:\.git)?\/?$/) ?? [];
  if (host === "github.com" && Bun.which("gh")) return buildOf("github", (await out(["gh", "api", `repos/${path}/commits/${tip}/check-runs?per_page=100`], repo)) ?? "");
  if (host.includes("gitlab") && Bun.which("glab")) return buildOf("gitlab", (await out(["glab", "api", `projects/${encodeURIComponent(path)}/pipelines?ref=${encodeURIComponent(branch)}&sha=${tip}&per_page=1`], repo)) ?? "");
  return null;
}

const timeOf = (file: string): number => {
  try {
    return statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
  } catch {
    return 0;
  }
};

export async function fetchedAt(repo: string): Promise<number | null> {
  const common = await out(["git", "rev-parse", "--git-common-dir"], repo);
  if (!common) return null;
  const dir = resolve(repo, common);
  const trees = existsSync(join(dir, "worktrees")) ? readdirSync(join(dir, "worktrees")).map((w) => join(dir, "worktrees", w)) : [];
  return Math.max(...[dir, ...trees].map((d) => timeOf(join(d, "FETCH_HEAD")))) || null;
}
