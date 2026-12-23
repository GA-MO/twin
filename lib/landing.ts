export type Landing = { in: string | null; next: string | null };

export const NOT_LANDED: Landing = { in: null, next: null };

const TRUNK = "develop";
const TRIALS = ["sit", "uat"];
const RELEASED = ["main", "master"];
const PLACES = [TRUNK, ...TRIALS, ...RELEASED];

function placesOf(repo: string, containing: string[] = []): { origin: string[]; local: string[] } {
  const refs = PLACES.flatMap((p) => [`refs/heads/${p}`, `refs/remotes/origin/${p}`]);
  const lines = Bun.spawnSync(["git", "-C", repo, "for-each-ref", "--format=%(refname)", ...containing, ...refs]).stdout.toString().split("\n");
  const under = (prefix: string) => PLACES.filter((p) => lines.includes(`${prefix}${p}`));
  return { origin: under("refs/remotes/origin/"), local: under("refs/heads/") };
}

export function landingOf(repo: string, branch: string): Landing {
  const all = placesOf(repo);
  const side = all.origin.length ? "origin" : "local";
  const places = all[side];
  const holds = placesOf(repo, ["--contains", `refs/heads/${branch}`])[side];
  const released = holds.find((p) => RELEASED.includes(p));
  if (released) return { in: released, next: null };
  const tests = places.filter((p) => !RELEASED.includes(p));
  const steps = tests.length ? tests : places.slice(0, 1);
  const last = steps.findLastIndex((p) => holds.includes(p));
  return { in: steps[last] ?? null, next: steps[last + 1] ?? null };
}
