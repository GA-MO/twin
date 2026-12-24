import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attention, type Row } from "../collectors/verify.ts";
import { VERIFY_SKILL, verifySkillAt } from "../lib/steps.ts";

const row = (name: string, skill: Row["skill"], runs = 1): Row => ({ name, runs, skill });

test("skills far behind the code and projects driven again and again with none reach the brief as one item each; fresh, barely driven or in-flight ones do not", () => {
  const items = attention([
    row("shop", { kind: "stale", behind: 22 }),
    row("blog", { kind: "stale", behind: 15 }),
    row("admin", { kind: "missing", runs: 3 }),
    row("site", { kind: "fresh", behind: 4 }),
    row("lab", { kind: "missing", runs: 2 }),
    row("pos", { kind: "in-flight" }),
    row("old", { kind: "stale", behind: 80 }, 0),
  ]);
  expect(items.map((i) => i.key)).toEqual(["verify:stale", "verify:missing"]);
  expect(items[0]?.title).toContain("shop 22, blog 15");
  expect(items[1]?.title).toContain("admin 3");
  expect(items[1]?.title).not.toMatch(/lab|pos|site/);
  expect(items[0]?.title).not.toContain("old");
  expect(attention([row("site", { kind: "fresh", behind: 0 })])).toEqual([]);
});

test("a verify skill counts only when the commit asked about has it", () => {
  const repo = mkdtempSync(join(tmpdir(), "twin-verify-"));
  const git = (...a: string[]) => Bun.spawnSync(["git", "-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...a]);
  git("init", "-q");
  git("commit", "-q", "--allow-empty", "-m", "base");
  const before = git("rev-parse", "HEAD").stdout.toString().trim();
  mkdirSync(join(repo, VERIFY_SKILL), { recursive: true });
  writeFileSync(join(repo, VERIFY_SKILL, "SKILL.md"), "---\nname: verify\n---\n");
  git("add", "-A");
  git("commit", "-q", "-m", "skill");
  expect(verifySkillAt(repo, before)).toBe(false);
  expect(verifySkillAt(repo, "HEAD")).toBe(true);
  expect(verifySkillAt(repo, "no-such-ref")).toBe(false);
  rmSync(repo, { recursive: true, force: true });
});

test("an owner who writes English is told about verify skills in English", () => {
  process.env.TWIN_LANG = "en";
  try {
    expect(attention([row("shop", { kind: "stale", behind: 22 }), row("admin", { kind: "missing", runs: 3 })]).map((i) => i.title)).toEqual([
      "verify skills behind the code (commits): shop 22: send a run that uses maintain-verification-skill (state/verify/)",
      "ui/bug/feature runs in 30 days but no verify skill yet (runs): admin 3: offer a run that uses create-verification-skill (state/verify/)",
    ]);
  } finally {
    process.env.TWIN_LANG = "th";
  }
});
