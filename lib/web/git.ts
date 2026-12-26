import { $ } from "bun";
import { backupRemote, lastBackup } from "../backup.ts";
import { ROOT } from "../profile.ts";
import type { CodeCopy, NotesCopy } from "./types.ts";

const PUSH_MS = 60_000;
const RELEASE_BRANCHES = ["main", "master"];

async function git(...args: string[]): Promise<string | null> {
  const r = await $`git -C ${ROOT} ${args}`.quiet().nothrow();
  return r.exitCode === 0 ? r.stdout.toString().trim() : null;
}

type Target = { remote: string; branch: string; upstream: string };

async function targetOf(): Promise<Target | null> {
  const branch = await git("branch", "--show-current");
  if (!branch) return null;
  const [remote, merge, upstream] = await Promise.all([git("config", `branch.${branch}.remote`), git("config", `branch.${branch}.merge`), git("rev-parse", "--abbrev-ref", "@{upstream}")]);
  return remote && merge && upstream ? { remote, branch: merge.replace(/^refs\/heads\//, ""), upstream } : null;
}

export const repoName = (url: string) => url.replace(/\.git$/, "").split(/[/\\:]/).filter(Boolean).slice(-2).join("/");

async function codeCopy(): Promise<CodeCopy> {
  const target = await targetOf();
  if (!target) return { state: "none" };
  const [reached, committed, ahead, head, url] = await Promise.all([
    git("reflog", "show", "--date=unix", "-1", "--format=%gd", target.upstream),
    git("log", "-1", "--format=%ct", target.upstream),
    git("rev-list", "--count", `${target.upstream}..HEAD`),
    git("rev-parse", "HEAD"),
    git("remote", "get-url", target.remote),
  ]);
  const at = Number(reached?.match(/@\{(\d+)\}/)?.[1] ?? committed) * 1000;
  if (!at || !head) return { state: "none" };
  const commits = Number(ahead);
  return commits ? { state: "ahead", at, commits, head, to: `${repoName(url ?? target.remote)}, ${target.branch}`, canPush: !RELEASE_BRANCHES.includes(target.branch) } : { state: "same", at };
}

async function notesCopy(): Promise<NotesCopy> {
  if (!(await backupRemote())) return { state: "local" };
  const last = lastBackup();
  if (!last || last.isKeptHere) return { state: "local" };
  if (last.isPushed && last.pushedAt !== null) return { state: "saved", at: last.pushedAt };
  return { state: "failed", at: last.pushedAt, why: last.line };
}

export async function savedCopies(): Promise<{ notes: NotesCopy; code: CodeCopy }> {
  const [notes, code] = await Promise.all([notesCopy(), codeCopy()]);
  return { notes, code };
}

export async function pushCode(head: string): Promise<"moved" | Error | null> {
  const target = await targetOf();
  if (!target || (await git("rev-parse", "HEAD")) !== head) return "moved";
  if (RELEASE_BRANCHES.includes(target.branch)) return new Error(`${target.branch} is only moved by a release.`);
  const p = Bun.spawn(["git", "-C", ROOT, "push", "--quiet", target.remote, `${head}:refs/heads/${target.branch}`], { stdin: "ignore", stdout: "ignore", stderr: "pipe", timeout: PUSH_MS, env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } });
  const [said, code] = await Promise.all([new Response(p.stderr).text(), p.exited]);
  if (code === 0) return null;
  if (/\[rejected\]|non-fast-forward|fetch first/.test(said)) return new Error("Git has changes this computer does not have yet. Update first, then push.");
  const lines = said.trim().split("\n");
  return new Error(lines.find((l) => /rejected|denied|fatal|error|ssh:/i.test(l)) ?? (lines[0] || "It took too long, so it was stopped."));
}
