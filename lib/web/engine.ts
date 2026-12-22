import { $ } from "bun";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { readFragments } from "../collector.ts";
import { CODE_ROOT, ROOT } from "../profile.ts";
import { changesIn, changesOf, compareVersions, CHANGELOG, parseVersion, VERSION } from "../version.ts";
import type { ActResult, Engine, NextVersion } from "./types.ts";

async function git(...args: string[]): Promise<string | null> {
  const r = await $`git -C ${ROOT} ${args}`.quiet().nothrow();
  return r.exitCode === 0 ? r.stdout.toString().trim() : null;
}

const SAID_CHARS = 1200;

const installed = () => parseVersion(readFileSync(join(CODE_ROOT, "package.json"), "utf8")) ?? VERSION;

async function nextVersion(version: string): Promise<NextVersion | null> {
  const [behind, ahead, edited] = await Promise.all([git("rev-list", "--count", "--no-merges", "HEAD..@{upstream}"), git("rev-list", "--count", "@{upstream}..HEAD"), git("diff", "--name-only", "HEAD")]);
  if (!Number(behind)) return null;
  const [pkg, changelog] = await Promise.all([git("show", "@{upstream}:package.json"), git("show", `@{upstream}:${CHANGELOG()}`)]);
  const next = pkg === null ? null : parseVersion(pkg);
  const isNewer = next !== null && compareVersions(next, version) > 0;
  return { version: isNewer ? next : null, changes: isNewer ? changesIn(changelog ?? "", version, next) : [], hold: Number(ahead) ? "own-commits" : edited ? "own-edits" : null };
}

export async function engineNow(): Promise<Engine> {
  const version = installed();
  const [last] = readFragments(["update"]);
  return {
    version,
    changes: changesOf(version),
    next: await nextVersion(version),
    check: last?.status === "off" ? null : { at: last?.okAt ? Date.parse(last.okAt) : null, failed: last?.status === "error" },
  };
}

let updating: Promise<ActResult> | null = null;

export function updateEngine(): Promise<ActResult> {
  updating ??= runUpdate().finally(() => (updating = null));
  return updating;
}

async function runUpdate(): Promise<ActResult> {
  const p = Bun.spawn([process.execPath, "twin.ts", "update"], { cwd: CODE_ROOT, stdin: "ignore", stdout: "ignore", stderr: "pipe", detached: true });
  const [err, code] = await Promise.all([new Response(p.stderr).text(), p.exited]);
  return code === 0 ? { ok: true } : { ok: false, why: err.trim().slice(0, SAID_CHARS) || "The update did not finish.", moved: false };
}
