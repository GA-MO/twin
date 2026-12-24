export type Landing = { in: string | null; next: string | null };

export const NOT_LANDED: Landing = { in: null, next: null };

export const TRUNK = "develop";
export const TRIALS = ["uat", "sit", "sit-2", "staging"];
export const RELEASED = ["main", "master"];
const ABANDONED_S = 60 * 86_400;

const PULLED_IN = /^(branch: |pull\b|rebase\b|commit \(merge\)|(merge|reset: moving to) (refs\/(heads|remotes)\/)?(origin\/)?(develop|uat|sit|sit-2|staging|main|master|HEAD)\b)/;

const run = (repo: string, args: string[]) => Bun.spawnSync(["git", "-C", repo, ...args]);
const lines = (repo: string, ...args: string[]) => run(repo, args).stdout.toString().split("\n").filter(Boolean);

function present(repo: string, root: string, names: string[], containing: string[] = []): string[] {
  const found = lines(repo, "for-each-ref", "--format=%(refname)", ...containing, ...names.map((n) => root + n));
  return names.filter((n) => found.includes(root + n));
}

function placesOf(repo: string): { root: string; places: string[]; main: string | undefined } {
  const known = [TRUNK, ...TRIALS, ...RELEASED];
  const origin = "refs/remotes/origin/";
  const head = lines(repo, "symbolic-ref", "-q", `${origin}HEAD`)[0]?.slice(origin.length);
  const shared = present(repo, origin, [...new Set([...known, ...(head ? [head] : [])])]);
  if (shared.length) return { root: origin, places: shared, main: head ?? shared.find((n) => RELEASED.includes(n)) };
  const local = present(repo, "refs/heads/", known);
  return { root: "refs/heads/", places: local, main: local.find((n) => RELEASED.includes(n)) };
}

export type Trial = { name: string; missing: number[] };

export const activeTrials = (newest: number, trials: Trial[]): string[] =>
  trials
    .filter((t) => t.missing.every((at) => newest - at < ABANDONED_S))
    .sort((a, b) => a.missing.length - b.missing.length)
    .map((t) => t.name);

function trialsAfter(repo: string, root: string, trials: string[]): string[] {
  const newest = Number(lines(repo, "log", "-1", "--format=%ct", root + TRUNK)[0]);
  return activeTrials(newest, trials.map((name) => ({ name, missing: lines(repo, "log", "--format=%ct", `${root}${name}..${root}${TRUNK}`).map(Number) })));
}

export function hasOwnWork(repo: string, from: string | null, branch: string): boolean {
  const ref = `refs/heads/${branch}`;
  if (run(repo, ["rev-parse", "-q", "--verify", ref]).exitCode !== 0) return false;
  const ahead = from ? run(repo, ["rev-list", "--count", `${from}..${ref}`]) : null;
  if (ahead?.exitCode === 0 && ahead.stdout.toString().trim() === "0") return false;
  const moves = lines(repo, "reflog", "show", "--format=%gs", ref);
  return !moves.length || moves.some((m) => !PULLED_IN.test(m));
}

export function landingOf(repo: string, branch: string): Landing {
  const { root, places, main } = placesOf(repo);
  const holds = present(repo, root, places, ["--contains", `refs/heads/${branch}`]);
  const released = holds.find((n) => RELEASED.includes(n));
  if (released) return { in: released, next: null };
  const trials = places.filter((n) => TRIALS.includes(n));
  const steps = places.includes(TRUNK) ? [TRUNK, ...trialsAfter(repo, root, trials)] : trials.length ? trials : main ? [main] : [];
  return { in: steps.findLast((n) => holds.includes(n)) ?? null, next: steps.find((n) => !holds.includes(n)) ?? null };
}
