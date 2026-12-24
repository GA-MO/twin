import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readShape } from "../lib/note-shape.ts";
import { branchesWith, buildOf, fetchedAt, type Reach, stagesOf, type Stop, usualRoute } from "../lib/stages.ts";
import { GIT_ID } from "./harness.ts";

const dir = mkdtempSync(join(tmpdir(), "twin-stages-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const git = (...args: string[]) => Bun.spawnSync(["git", "-C", dir, ...args], { env: { ...process.env, ...GIT_ID } }).stdout.toString().trim();
const commit = (name: string) => {
  writeFileSync(join(dir, name), name);
  git("add", "-A");
  git("commit", "-qm", name);
  return git("rev-parse", "--short=10", "HEAD");
};
const land = (branch: string, at: string) => git("update-ref", `refs/remotes/origin/${branch}`, at);

git("init", "-qb", "work");
const [first, second, third] = [commit("one"), commit("two"), commit("three")];
land("develop", second);
land("uat", second);
land("sit-2", first);
land("main", first);
land("release-1", first);
land("uat-old", third);

const ROUTE: Stop[] = [{ name: "Develop", branch: "develop" }, { name: "UAT", branch: "uat" }, { name: "SIT", branch: "sit-2" }, { name: "Production", branch: "release-*" }];

test("a commit is found in the branches of the project's own route and in no other, and one that is not there is named", async () => {
  const held = async (...commits: string[]) => (await branchesWith(dir, ROUTE, commits))?.held.map((h) => h?.branch ?? null);
  expect(await held(first)).toEqual(["develop", "uat", "sit-2", "release-1"]);
  expect(await held(second)).toEqual(["develop", "uat", null, null]);
  expect(await held(first, second)).toEqual(["develop", "uat", null, null]);
  expect(await held(third)).toEqual([null, null, null, null]);
  expect(await branchesWith(dir, ROUTE, ["abc1234"])).toBeNull();
  const found = await branchesWith(dir, ROUTE, ["abc1234", second]);
  expect([found?.commits, found?.lost]).toEqual([[second], ["abc1234"]]);
  expect(found?.held[0]?.tip).toStartWith(second);
  expect(await branchesWith(join(dir, "nowhere"), ROUTE, [first])).toBeNull();
});

test("a project with no route of its own ends in its release branch, whichever branch is its default", async () => {
  const route = async () => (await usualRoute(dir)).map((s) => s.name).join(" ");
  expect(await route()).toBe("Develop UAT SIT-2 Main");
  for (const branch of ["develop", "uat", "main"]) {
    git("symbolic-ref", "refs/remotes/origin/HEAD", `refs/remotes/origin/${branch}`);
    expect([branch, await route()]).toEqual([branch, "Develop UAT SIT-2 Main"]);
  }
  git("symbolic-ref", "-d", "refs/remotes/origin/HEAD");
});

test("the age of the branches is the last fetch from any worktree, and a project that is one can be read", async () => {
  expect(await fetchedAt(dir)).toBeNull();
  const tree = join(dir, "tree");
  git("worktree", "add", "-q", tree, "HEAD");
  const inside = Bun.spawnSync(["git", "-C", tree, "rev-parse", "--git-dir"]).stdout.toString().trim();
  writeFileSync(join(inside, "FETCH_HEAD"), "");
  expect(await fetchedAt(dir)).toBeGreaterThan(0);
  expect(await fetchedAt(tree)).toBe(await fetchedAt(dir));
  expect(await fetchedAt(join(dir, "nowhere"))).toBeNull();
});

test("a stage is full only when the code is in, its build did not fail and somebody wrote down a check of that code", () => {
  const at = (...branches: (string | null)[]): Reach[] => ROUTE.map((_, i) => ({ held: branches[i] ? { branch: branches[i]!, tip: "t" } : null, build: null }));
  const story = (...lines: string[]) => readShape(`## Story\n${lines.map((l) => `- ${l}`).join("\n")}`).story;
  const states = (reach: Reach[], ...lines: string[]) => stagesOf(ROUTE, reach, story(...lines)).map((s) => s.state).join(" ");
  const sent = "2026-12-04 Sent up · 4b1f2ac";
  expect(states(at("develop", "uat"), sent)).toBe("full in off off");
  expect(states(at("develop", "uat"), "2026-12-05 Seen · Nok · checked uat", sent)).toBe("full full off off");
  expect(states(at("develop", "uat"), "2026-12-04 Seen and sent · checked UAT · 4b1f2ac")).toBe("full full off off");
  expect(states(at("develop", "uat"), sent, "2026-12-03 The old one seen · checked UAT")).toBe("full in off off");
  expect(states(at("develop", "uat"), "2026-12-05 Seen · checked Moon", sent)).toBe("full in off off");
  expect(states(at(null, null, "sit-2"), sent)).toBe("off off in off");
  expect(stagesOf(ROUTE, at(null, null, "sit-2"), story(sent)).map((s) => s.isSkipped)).toEqual([true, true, false, false]);
  expect(states(at("develop", "uat"), "2026-12-05 Second fix · 99e8d7c", "2026-12-05 Seen · checked UAT", sent)).toBe("full in off off");
  expect(stagesOf(ROUTE.slice(1), at("uat").slice(0, 3), story(sent))[0]!.state).toBe("in");
  expect(states(at(), sent)).toBe("off off off off");
  const built = (build: Reach["build"]) => states(at("develop", "uat").map((r, i) => (i === 1 ? { ...r, build } : r)), "2026-12-05 Seen · checked UAT", sent);
  expect([built("failed"), built("running"), built("passed")]).toEqual(["full failed off off", "full in off off", "full full off off"]);
});

test("a stage with no branch is reached by what the story says", () => {
  const route: Stop[] = [{ name: "Develop", branch: "develop" }, { name: "UAT" }, { name: "Production" }];
  const reach: Reach[] = [{ held: { branch: "develop", tip: "t" }, build: null }, { held: null, build: null }, { held: null, build: null }];
  const states = (...lines: string[]) => stagesOf(route, reach, readShape(`## Story\n${lines.join("\n")}`).story).map((s) => s.state).join(" ");
  expect(states("- 2026-12-04 Landed · 4b1f2ac")).toBe("full off off");
  expect(states("- 2026-12-05 Sent up · on UAT", "- 2026-12-04 Landed · 4b1f2ac")).toBe("full in off");
  expect(states("- 2026-12-05 Seen · checked UAT", "- 2026-12-04 Landed · 4b1f2ac")).toBe("full full off");
});

test("the last build is read from either host, and an answer that is not one says nothing", () => {
  const runs = (...all: [string, string | null][]) => JSON.stringify({ check_runs: all.map(([status, conclusion]) => ({ status, conclusion })) });
  expect(["success", "failed", "running", "canceled"].map((status) => buildOf("gitlab", JSON.stringify([{ status }])))).toEqual(["passed", "failed", "running", null]);
  expect(buildOf("github", runs(["completed", "success"], ["completed", "skipped"]))).toBe("passed");
  expect(buildOf("github", runs(["completed", "success"], ["completed", "failure"]))).toBe("failed");
  expect(buildOf("github", runs(["completed", "failure"], ["in_progress", null]))).toBe("running");
  for (const conclusion of ["cancelled", "action_required", "stale", null]) expect(buildOf("github", runs(["completed", "success"], ["completed", conclusion]))).toBeNull();
  for (const raw of ["", "[]", "{}", "not json", runs()]) expect([buildOf("gitlab", raw), buildOf("github", raw)]).toEqual([null, null]);
});
