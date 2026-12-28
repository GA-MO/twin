import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Gates, missingSystems, openGates } from "../scripts/gates.ts";

const PLANS = join(import.meta.dir, "../docs/plans");

test("a gate is open until it is closed, and again once something it covers changed or its commit is gone", async () => {
  const gate = (name: string, closedOn: string | null) => ({ gate: name, covers: ["lib"], closedOn });
  const changed: Record<string, string[] | null> = { aaaaaaa: [], bbbbbbb: ["lib/a.ts", "lib/b.ts", "lib/c.ts", "lib/d.ts"], ccccccc: null };
  expect(await openGates([gate("1", null), gate("2", "aaaaaaa"), gate("3", "bbbbbbb"), gate("4", "ccccccc")], async (commit) => changed[commit] ?? null)).toEqual([
    "1: not closed",
    "3: closed on bbbbbbb, and 4 files it covers changed since (lib/a.ts, lib/b.ts, lib/c.ts, …)",
    "4: closed on ccccccc, which is not in this branch",
  ]);
});

test("a system counts only when its own job passed, over all runs of the commit, and the one that releases is tested right there", () => {
  const job = (name: string, conclusion: string | null) => ({ name, conclusion });
  expect(missingSystems([], "darwin")).toEqual(["ubuntu", "windows"]);
  expect(missingSystems([], "linux")).toEqual(["macos", "windows"]);
  expect(missingSystems([], "win32")).toEqual(["ubuntu", "macos"]);
  expect(missingSystems([job("test (ubuntu-latest)", "success"), job("test (macos-latest)", "cancelled"), job("test (windows-latest)", null), job("try (windows-latest)", "success")], "linux")).toEqual(["macos", "windows"]);
  expect(missingSystems([job("test (macos-latest)", "cancelled"), job("test (macos-latest)", "success"), job("test (ubuntu-latest)", "success"), job("test (windows-latest)", "success")], "linux")).toEqual([]);
});

test("each release plan names every gate that its list holds", () => {
  for (const dir of readdirSync(PLANS).filter((d) => /^release-\d+\.\d+\.\d+$/.test(d))) {
    const plan = readFileSync(join(PLANS, `${dir}.md`), "utf8");
    for (const { gate } of Gates.parse(JSON.parse(readFileSync(join(PLANS, dir, "gates.json"), "utf8")))) expect(plan).toContain(`### ${gate.replace(" ", ". ")}\n`);
  }
});

test("every file CI runs on macOS and Windows is there, since bun passes over a name it cannot find", () => {
  const files = readFileSync(join(import.meta.dir, "every-system.txt"), "utf8").split(/\r?\n/).filter(Boolean);
  expect(files.filter((f) => !existsSync(join(import.meta.dir, "..", f)))).toEqual([]);
  expect(files.length).toBeGreaterThan(0);
});
