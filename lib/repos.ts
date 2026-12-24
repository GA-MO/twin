import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tr } from "./lang.ts";
import { ROOT } from "./profile.ts";

export type RepoLine = { name: string; branch: string; dirty: number; ahead: number; lastCommitDays: number | null; hasSession: boolean; remote: string };

const DIR = join(ROOT, "state/projects");
const HEAD = ["| project | branch | dirty | ↑ | last commit | session | remote |", "|---|---|---|---|---|---|---|"];
const NEXT = /^- (?:ถัดไป|Next): /;

export const nextLine = (next: string) => tr(`- ถัดไป: ${next}`, `- Next: ${next}`);

export const renderRepos = (repos: RepoLine[]): string =>
  [...HEAD, ...repos.map((r) => `| ${r.name} | ${r.branch} | ${r.dirty} | ${r.ahead} | ${r.lastCommitDays ?? Infinity}d | ${r.hasSession ? "●" : ""} | ${r.remote} |`)].join("\n");

export function parseRepos(text: string): RepoLine[] {
  return text.split("\n").flatMap((line) => {
    const [, name, branch, dirty, ahead, days, session, remote] = line.split("|").map((c) => c.trim());
    if (!name || branch === undefined || days === undefined || !/^(\d+|Infinity)d$/.test(days)) return [];
    const last = Number(days.slice(0, -1));
    return [{ name, branch, dirty: Number(dirty), ahead: Number(ahead), lastCommitDays: Number.isFinite(last) ? last : null, hasSession: session === "●", remote: remote ?? "" }];
  });
}

export function readRepos(): RepoLine[] | null {
  const file = join(DIR, "index.md");
  return existsSync(file) ? parseRepos(readFileSync(file, "utf8")) : null;
}

export function readPlanNext(): Map<string, string> {
  if (!existsSync(DIR)) return new Map();
  return new Map(
    readdirSync(DIR)
      .filter((f) => f.endsWith(".md") && f !== "index.md")
      .flatMap((f): [string, string][] => {
        const line = readFileSync(join(DIR, f), "utf8").split("\n").filter((l) => NEXT.test(l)).map((l) => l.replace(NEXT, "").trim()).findLast((l) => l && l !== "-");
        return line ? [[f.slice(0, -3), line]] : [];
      }),
  );
}
