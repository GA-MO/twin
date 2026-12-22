import { dateOf } from "./ledger.ts";
import { ROOT } from "./profile.ts";

const ROUND_GAP_MS = 6 * 3_600_000;
const COMMITS_READ = 200;
const FIXED = /^Fixed-miss: *(\S+) *$/gm;

export type ImproveCommit = { at: string; hash: string; what: string; fixed: string[] };
export type Round = { date: string; commits: ImproveCommit[] };

export function improveCommits(): ImproveCommit[] {
  const r = Bun.spawnSync(["git", "-C", ROOT, "log", "--grep=^improve:", "--format=%x1e%cI%x09%h%x09%s%n%b", `-${COMMITS_READ}`]);
  return r.stdout
    .toString()
    .split("\x1e")
    .flatMap((entry) => {
      const [head = "", ...body] = entry.split("\n");
      const [when = "", hash = "", ...subject] = head.split("\t");
      const at = new Date(when);
      return hash && !Number.isNaN(at.getTime()) ? [{ at: at.toISOString(), hash, what: subject.join("\t").replace(/^improve:\s*/, ""), fixed: [...body.join("\n").matchAll(FIXED)].map((m) => m[1] ?? "") }] : [];
    });
}

export function roundsOf(commits: ImproveCommit[]): Round[] {
  const rounds: { start: number; commits: ImproveCommit[] }[] = [];
  for (const c of commits) {
    const at = Date.parse(c.at);
    const round = rounds.at(-1);
    if (round && (round.start - at <= ROUND_GAP_MS || dateOf(new Date(round.start)) === dateOf(new Date(at)))) {
      round.start = at;
      round.commits.push(c);
    } else rounds.push({ start: at, commits: [c] });
  }
  return rounds.map((r) => ({ date: dateOf(new Date(r.start)), commits: r.commits }));
}
