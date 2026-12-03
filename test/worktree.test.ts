import { expect, test } from "bun:test";
import { $ } from "bun";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { removeWorktree } from "../lib/dispatch.ts";

test("a worktree holding a read-only folder is removed, not left on disk while git forgets it", async () => {
  const dir = mkdtempSync(join(tmpdir(), "twin-worktree-"));
  const repo = join(dir, "repo");
  const worktree = join(repo, ".claude/worktrees/gamo-x");
  mkdirSync(repo);
  writeFileSync(join(repo, ".gitignore"), ".twin-scratch/\n");
  await $`git -C ${repo} init -q && git -C ${repo} add . && git -C ${repo} -c user.email=t@t -c user.name=t commit -qm i`.quiet();
  await $`git -C ${repo} worktree add -q ${worktree} -b gamo/x`.quiet();
  const browsers = join(worktree, ".twin-scratch/eval/browsers");
  mkdirSync(join(browsers, "chromium"), { recursive: true });
  writeFileSync(join(browsers, "chromium/bin"), "x");
  chmodSync(join(browsers, "chromium"), 0o555);
  chmodSync(browsers, 0o555);

  expect(await removeWorktree(repo, worktree)).toBe(true);
  expect(existsSync(worktree)).toBe(false);
  expect((await $`git -C ${repo} worktree list`.text()).includes("gamo-x")).toBe(false);
  rmSync(dir, { recursive: true, force: true });
});
