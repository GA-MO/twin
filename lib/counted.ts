import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { z } from "zod";
import { inside } from "./paths.ts";
import { ROOT } from "./profile.ts";

export const SETTLE_HOURS = 12;
const HOUR = 3_600_000;
const EVAL_SLUG = "eval-";
const TEMP_ROOTS = [tmpdir(), "/tmp", "/var/folders"].flatMap((root) => (existsSync(root) ? [root, realpathSync.native(root)] : [root]));

const RunJson = z.looseObject({ kind: z.string().optional(), session: z.string().optional(), isolated: z.boolean().optional(), project: z.string().optional(), slug: z.string().optional(), repo: z.string().optional(), startedAt: z.string().optional() });
export type RunFile = z.infer<typeof RunJson>;

export function readRun(dir: string): RunFile | null {
  try {
    return RunJson.parse(JSON.parse(readFileSync(join(dir, "run.json"), "utf8")));
  } catch {
    return null;
  }
}

export const isOwn = (run: Pick<RunFile, "repo">) => run.repo !== undefined && relative(ROOT, run.repo) === "";

export function isHarness(run: Pick<RunFile, "repo" | "isolated" | "slug">): boolean {
  const repo = run.repo;
  return repo === undefined || run.isolated === true || run.slug?.startsWith(EVAL_SLUG) === true || (!isOwn(run) && TEMP_ROOTS.some((root) => inside(root, repo)));
}

export function settlesAt(dir: string): number | null {
  const closed = join(dir, "closed.md");
  if (existsSync(closed)) return statSync(closed).mtimeMs;
  const last = Math.max(1, ...readdirSync(dir).flatMap((d) => (/^turn-\d+$/.test(d) ? [Number(d.slice(5))] : [])));
  const exit = join(dir, `turn-${last}`, "exit");
  return existsSync(exit) ? statSync(exit).mtimeMs + SETTLE_HOURS * HOUR : null;
}
