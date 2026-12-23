import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { landingOf } from "../lib/landing.ts";
import { GIT_ID } from "./harness.ts";

const root = mkdtempSync(join(tmpdir(), "twin-landing-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

function repoWith(name: string, branches: string[]) {
  const dir = join(root, name);
  const git = (...args: string[]) => expect(Bun.spawnSync(["git", ...args], { cwd: dir, env: { ...process.env, ...GIT_ID } }).exitCode).toBe(0);
  Bun.spawnSync(["git", "init", "-q", "-b", branches[0]!, dir]);
  git("commit", "-q", "--allow-empty", "-m", "base");
  for (const b of branches.slice(1)) git("branch", b);
  git("switch", "-q", "-c", "nova/job");
  git("commit", "-q", "--allow-empty", "-m", "work");
  const put = (branch: string) => git("branch", "-f", branch, "nova/job");
  return { dir, git, put, now: () => landingOf(dir, "nova/job") };
}

test("work goes to develop first, then through the test branches the project has, and never offers the release branch", () => {
  const client = repoWith("client", ["main", "develop", "sit", "uat"]);
  expect(client.now()).toEqual({ in: null, next: "develop" });
  client.put("develop");
  expect(client.now()).toEqual({ in: "develop", next: "uat" });
  client.put("uat");
  expect(client.now()).toEqual({ in: "uat", next: "sit" });
  client.put("sit");
  expect(client.now()).toEqual({ in: "sit", next: null });
  client.put("main");
  expect(client.now()).toEqual({ in: "main", next: null });
});

test("a project with only develop and main is done at develop, and one with only main lands in main", () => {
  const own = repoWith("own", ["main", "develop"]);
  expect(own.now().next).toBe("develop");
  own.put("develop");
  expect(own.now()).toEqual({ in: "develop", next: null });
  const small = repoWith("small", ["master"]);
  expect(small.now()).toEqual({ in: null, next: "master" });
  small.put("master");
  expect(small.now()).toEqual({ in: "master", next: null });
  const odd = repoWith("odd", ["trunk"]);
  expect(odd.now()).toEqual({ in: null, next: null });
  odd.git("update-ref", "refs/remotes/origin/trunk", "trunk");
  odd.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
  expect(odd.now()).toEqual({ in: null, next: "trunk" });
});

test("with a remote, work counts as landed only once the remote has it", () => {
  const shared = repoWith("shared", ["main", "develop"]);
  shared.git("update-ref", "refs/remotes/origin/develop", "develop");
  shared.git("update-ref", "refs/remotes/origin/main", "main");
  shared.put("develop");
  expect(shared.now()).toEqual({ in: null, next: "develop" });
  shared.git("update-ref", "refs/remotes/origin/develop", "nova/job");
  expect(shared.now()).toEqual({ in: "develop", next: null });
});

test("work that skipped develop still has develop ahead of it", () => {
  const skipped = repoWith("skipped", ["main", "develop", "uat"]);
  skipped.put("uat");
  expect(skipped.now()).toEqual({ in: "uat", next: "develop" });
});

test("a test branch nobody has moved for months is not offered, and the one in use is", () => {
  const { dir, git, put, now } = repoWith("abandoned", ["main", "develop", "uat", "sit-2"]);
  const old = Bun.spawnSync(["git", "commit-tree", "-m", "old", "main^{tree}"], { cwd: dir, env: { ...process.env, ...GIT_ID, GIT_COMMITTER_DATE: "2020-01-01T00:00:00Z" } }).stdout.toString().trim();
  git("branch", "sit", old);
  put("develop");
  put("uat");
  expect(now()).toEqual({ in: "uat", next: "sit-2" });
});
