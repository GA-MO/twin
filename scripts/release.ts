import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { $ } from "bun";
import { findChrome } from "../lib/chrome.ts";
import { CHANGELOG, compareVersions, parseChangelog, parseVersion } from "../lib/version.ts";
import { surfaceNow } from "../test/surface.ts";
import { type ChangedSince, CiJobs, Gates, missingSystems, openGates } from "./gates.ts";

const ROOT = join(import.meta.dir, "..");
const BRANCH = "develop";
const dry = process.argv.includes("--dry");
const unknown = process.argv.slice(2).filter((a) => a !== "--dry");

const git = async (...args: string[]) => (await $`git -C ${ROOT} ${args}`.quiet().text()).trim();
const fail = (why: string, fix: string): never => {
  console.error(`release stopped: ${why}\nfix: ${fix}`);
  process.exit(1);
};

if (unknown.length) fail(`unknown argument ${unknown.join(" ")}`, "bun run release [--dry]");

const version = parseVersion(readFileSync(join(ROOT, "package.json"), "utf8")) ?? fail("package.json has no x.y.z version", "set version in package.json to the new x.y.z");
const tag = `v${version}`;

const branch = await git("branch", "--show-current");
if (branch !== BRANCH) fail(`on branch ${branch || "(detached)"}, releases go from ${BRANCH}`, `git switch ${BRANCH}`);
if (await git("status", "--porcelain")) fail("the working tree has uncommitted changes", "commit or stash them first");

await git("fetch", "--quiet", "--tags", "origin");
const head = await git("rev-parse", "HEAD");
if (head !== (await git("rev-parse", `origin/${BRANCH}`))) fail(`${BRANCH} is not the same as origin/${BRANCH}`, `git pull --ff-only, push ${BRANCH}, then release again`);
if ((await $`git -C ${ROOT} merge-base --is-ancestor origin/main HEAD`.quiet().nothrow()).exitCode !== 0) fail("origin/main has commits that develop does not", "merge main into develop first");

const tags = (await git("tag", "--list", "v*")).split("\n").map((t) => t.slice(1)).filter((t) => /^\d+\.\d+\.\d+$/.test(t));
const latest = tags.sort(compareVersions).at(-1) ?? null;
if (latest && compareVersions(version, latest) <= 0) fail(`package.json says ${version}, but v${latest} is already released`, `bump version in package.json above ${latest} and add a ${"`## x.y.z · YYYY-MM-DD`"} entry to ${CHANGELOG}`);

const newest = parseChangelog(readFileSync(join(ROOT, CHANGELOG), "utf8"))[0];
if (newest?.version !== version) fail(`${CHANGELOG} has no entry for ${version} on top`, `add ${"`## " + version + " · " + new Date().toISOString().slice(0, 10) + "`"} with one to five lines of what changed for the owner`);

const plan = `docs/plans/release-${version}`;
const changedSince: ChangedSince = async (commit, paths) => {
  if ((await $`git -C ${ROOT} merge-base --is-ancestor ${commit} HEAD`.quiet().nothrow()).exitCode !== 0) return null;
  return (await git("diff", "--name-only", commit, "HEAD", "--", ...paths)).split("\n").filter(Boolean);
};
if (existsSync(join(ROOT, `${plan}.md`))) {
  const open = await openGates(Gates.parse(JSON.parse(readFileSync(join(ROOT, plan, "gates.json"), "utf8"))), changedSince);
  if (open.length) fail(`${open.length} gates of ${plan}.md are open\n  ${open.join("\n  ")}`, "close each one, write its commit in gates.json, commit, then release again");
}

const older = latest ? (await git("diff", "--name-only", `v${latest}`, "HEAD", "--", "test/mods")).split("\n").filter((f) => tags.some((t) => f.startsWith(`test/mods/${t}/`))) : [];
if (older.length) fail(`the pages kept from released versions were changed: ${older.join(", ")}`, "put them back as they were released, and mend the engine instead");
const surfaceFile = join(ROOT, "test/mods", version, "surface.json");
const kept = existsSync(surfaceFile) ? readFileSync(surfaceFile, "utf8") : null;
const newestKept = tags.toReversed().find((t) => existsSync(join(ROOT, "test/mods", t, "surface.json")));
const surface = `${JSON.stringify(surfaceNow(), null, 1)}\n`;
if (kept === null ? surface !== (newestKept ? readFileSync(join(ROOT, "test/mods", newestKept, "surface.json"), "utf8") : null) : kept !== surface) fail(`what a mod may use changed, and test/mods/${version} does not hold it`, `bun scripts/surface.ts ${version}, add a page that uses what is new, commit, then release again`);

const runs = await $`gh run list --workflow test.yml --commit ${head} --json databaseId --jq ${".[].databaseId"}`.cwd(ROOT).quiet().nothrow();
if (runs.exitCode !== 0) fail(`CI could not be read: ${runs.stderr.toString().trim()}`, "sign in with gh auth login, then release again");
const jobs = await Promise.all(
  runs.text().split("\n").filter(Boolean).map(async (id) => CiJobs.parse(await $`gh run view ${id} --json jobs --jq .jobs`.cwd(ROOT).quiet().json())),
);
const missing = missingSystems(jobs.flat(), process.platform);
if (missing.length) fail(`no passed CI run of ${head.slice(0, 7)} on ${missing.join(", ")}`, `gh workflow run test.yml --ref ${BRANCH} -f system=<${missing.join(" or ")}>, one run for each, wait until it is green, then release again`);

if (!findChrome()) fail("there is no Chrome here, so the pages cannot be opened", "install Chrome, then release again");

const checks = [
  ["bunx tsc --noEmit -p .", () => $`bunx tsc --noEmit -p .`],
  ["bun test", () => $`bun test`],
] as const;
const testedFile = resolve(ROOT, await git("rev-parse", "--git-path", "release-tested"));
const tested = existsSync(testedFile) && readFileSync(testedFile, "utf8") === head;
if (tested) console.log(`${head.slice(0, 7)} passed every test here already`);
else for (const [name, run] of checks) if ((await run().cwd(ROOT).quiet().nothrow()).exitCode !== 0) fail(`${name} failed`, `run ${name}, fix what it names, commit, then release again`);
writeFileSync(testedFile, head);

const since = latest ? `v${latest}..HEAD` : "HEAD";
const count = (await git("rev-list", "--count", since)) || "0";
console.log(`${latest ? `v${latest}` : "first release"} → ${tag} · ${count} commits · ${head.slice(0, 7)}`);
if (dry) {
  console.log(`dry run: would push ${head.slice(0, 7)} to main, tag ${tag} and push the tag`);
  process.exit(0);
}

await git("push", "--quiet", "origin", `HEAD:refs/heads/main`);
await git("tag", "-a", tag, head, "-m", `twin ${version}`);
await git("push", "--quiet", "origin", tag);
if ((await $`git -C ${ROOT} show-ref --quiet refs/heads/main`.nothrow()).exitCode === 0) await git("branch", "-f", "main", "origin/main");
console.log(`released ${tag}: main and the tag are on origin; the README badge reads the new tag`);
