import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CHANGES_SHOWN, changesIn, compareVersions, parseChangelog, parseVersion } from "../lib/version.ts";

const ROOT = dirname(import.meta.dir);
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

test("package.json has the version the newest entry of both changelogs names, and every entry says what changed in one to five lines", () => {
  const version = parseVersion(read("package.json"));
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  const en = parseChangelog(read("CHANGELOG.md"));
  const th = parseChangelog(read("CHANGELOG.th.md"));
  expect(en[0]?.version).toBe(version!);
  expect(th.map((r) => r.version)).toEqual(en.map((r) => r.version));
  for (const r of [...en, ...th]) {
    expect(r.changes.length).toBeGreaterThanOrEqual(1);
    expect(r.changes.length).toBeLessThanOrEqual(CHANGES_SHOWN);
  }
  expect([...en.map((r) => r.version)].sort((a, b) => compareVersions(b, a))).toEqual(en.map((r) => r.version));
});

test("versions compare by number, not by text", () => {
  expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
  expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
  expect(compareVersions("0.1.0", "0.1.1")).toBeLessThan(0);
});

test("a package.json without a semver version reads as none instead of a wrong number", () => {
  for (const bad of ["", "{", "{}", '{"version":""}', '{"version":"1.0"}', '{"version":"v1.0.0"}', '{"version":1}', '{"version":"1.0.0-beta"}']) expect(parseVersion(bad)).toBeNull();
  expect(parseVersion('{"version":"2.3.4"}')).toBe("2.3.4");
});

const LOG = `# Changelog

## 0.3.0 · 2026-12-10

- c1
- c2

## 0.2.0 · 2026-12-09

- b1
- b2
- b3

## 0.1.0 · 2026-12-08

- a1
`;

test("what changed between two versions is the entries after the old one up to the new one, at most five lines", () => {
  expect(changesIn(LOG, "0.2.0", "0.3.0")).toEqual(["c1", "c2"]);
  expect(changesIn(LOG, "0.1.0", "0.3.0")).toEqual(["0.3.0: c1", "0.3.0: c2", "0.2.0: b1", "0.2.0: b2", "0.2.0: b3"]);
  const all = changesIn(LOG, null, "0.3.0");
  expect(all.length).toBe(CHANGES_SHOWN);
  expect(all.at(-1)).toContain("2");
  expect(changesIn(LOG, "0.3.0", "0.3.0")).toEqual([]);
  expect(changesIn(LOG, "0.9.0", "0.3.0")).toEqual([]);
  expect(changesIn("", "0.1.0", "0.3.0")).toEqual([]);
});
