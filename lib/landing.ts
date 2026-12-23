export type Landing = { in: string | null; next: string | null };

export const NOT_LANDED: Landing = { in: null, next: null };

const TRUNK = "develop";
const TRIALS = ["uat", "sit", "sit-2", "staging"];
const RELEASED = ["main", "master"];
const ABANDONED_S = 60 * 86_400;

type Place = { name: string; at: number };

const git = (repo: string, ...args: string[]) => Bun.spawnSync(["git", "-C", repo, ...args]).stdout.toString().trim();

function placesUnder(repo: string, root: string, names: string[], containing: string[] = []): Place[] {
  const lines = git(repo, "for-each-ref", "--format=%(committerdate:unix) %(refname)", ...containing, ...names.map((n) => root + n)).split("\n");
  return names.flatMap((name) => {
    const line = lines.find((l) => l.endsWith(` ${root}${name}`));
    return line ? [{ name, at: Number(line.split(" ")[0]) }] : [];
  });
}

function placesOf(repo: string): { root: string; places: Place[] } {
  const known = [TRUNK, ...TRIALS, ...RELEASED];
  const origin = "refs/remotes/origin/";
  const shared = placesUnder(repo, origin, known);
  if (shared.length) return { root: origin, places: shared };
  const main = git(repo, "symbolic-ref", "-q", `${origin}HEAD`).slice(origin.length);
  if (main) return { root: origin, places: placesUnder(repo, origin, [main]) };
  return { root: "refs/heads/", places: placesUnder(repo, "refs/heads/", known) };
}

export function landingOf(repo: string, branch: string): Landing {
  const { root, places } = placesOf(repo);
  const names = places.map((p) => p.name);
  const holds = placesUnder(repo, root, names, ["--contains", `refs/heads/${branch}`]).map((p) => p.name);
  const released = holds.find((n) => RELEASED.includes(n));
  if (released) return { in: released, next: null };
  const trunk = places.find((p) => p.name === TRUNK);
  const trials = places.filter((p) => TRIALS.includes(p.name) && (!trunk || trunk.at - p.at < ABANDONED_S)).map((p) => p.name);
  const steps = trunk ? [TRUNK, ...trials] : trials.length ? trials : names.slice(0, 1);
  const last = steps.findLastIndex((n) => holds.includes(n));
  const isPastTrunk = !trunk || holds.includes(TRUNK);
  return { in: steps[last] ?? null, next: (isPastTrunk ? steps[last + 1] : TRUNK) ?? null };
}
