import { expect, test } from "bun:test";
import { cpSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox } from "./harness.ts";

const SKILL = join(import.meta.dir, "../.claude/skills/mod");
const EXAMPLES = join(SKILL, "examples");
const { behind, remembered, touched, updateFor } = await import(join(EXAMPLES, "dev/match.js"));

test("the pages an owner starts from load and draw under any name, and the list of widgets names each one", () => {
  const s = sandbox("twin-mod-examples-");
  try {
    const ok = (args: string[]) => {
      const r = s.twin(args, "", { TWIN_LANG: "en" });
      if (r.code) throw new Error(`${args.join(" ")}: ${r.err || r.out}`);
      return r.out;
    };
    ok(["setup", "nova", "--no-schedule", "--no-doctor", "--no-sync"]);
    const names = readdirSync(EXAMPLES);
    for (const name of names) cpSync(join(EXAMPLES, name), join(s.repo, "profile/pages", `my-${name}`), { recursive: true });
    const tried = ok(["page", "try"]);
    expect(tried).not.toContain("⚠");
    expect(tried.match(/^- works/gm) ?? []).toHaveLength(names.length);
  } finally {
    s.remove();
  }
  const list = readFileSync(join(SKILL, "examples.md"), "utf8");
  for (const [page, file, widget] of [["home", "kit.js", /(\w+): "[^"]*"(?=[,} ])/g], ["dev", "dev.js", /^ {2}(\w+): \{ title:/gm]] as const) {
    const text = readFileSync(join(EXAMPLES, page, file), "utf8");
    const found = [...(page === "home" ? (text.match(/const NAMES = .*/)?.[0] ?? "") : text).matchAll(widget)].map((m) => m[1]);
    expect(found).toHaveLength(9);
    for (const id of found) expect(list).toContain(`| \`${page}\` \`${id}\` |`);
  }
}, 120_000);

const hole = { since: "15.0.0", fixed: ["15.4.9", "15.5.31", "16.5.2"] };
test.each([
  ["16.5.1", "16.5.2"], ["16.5.2", null], ["16.6.0", null], ["16.4.0", "16.5.2"], ["15.4.8", "15.4.9"], ["15.4.10", null], ["15.5.4", "15.5.31"], ["14.2.3", null], ["17.0.0", null], ["15.2.0", "15.4.9"],
])("a project on %s is told to go to %s", (version, to) => expect(updateFor(version, hole)).toBe(to));

test("without a first version every older one is in danger, and without a fix nothing is claimed", () => {
  expect(updateFor("1.0.0", { since: null, fixed: ["1.0.4"] })).toBe("1.0.4");
  expect(updateFor("1.0.0", { since: null, fixed: [] })).toBe(null);
});

test("holes of one package are one update, to the newest fix, and what touches a project comes first", () => {
  const of = (name: string, danger: string, more = {}) => ({ package: name, danger, since: null, fixed: ["2.0.0"], url: `https://x.dev/${name}/${danger}`, title: danger, ...more });
  const list: { package: string; hits: { to: string }[]; holes: unknown[]; first: { danger: string } }[] = touched([of("a", "critical"), of("b", "low"), of("b", "high", { fixed: ["1.5.0", "2.1.0"] }), of("b", "moderate", { since: "3.0.0" })], [{ package: "b", project: "shop", version: "1.6.0" }]);
  expect(list.map((h) => [h.package, h.hits.map((x) => x.to), h.holes.length, h.first.danger])).toEqual([["b", ["2.1.0"], 2, "high"], ["a", [], 1, "critical"]]);
  expect(touched([], [])).toEqual([]);
  expect(behind([{ package: "b", version: "1.0.0", breaks: false }], [{ package: "b", project: "shop", version: "1.0.0" }])[0].hits).toEqual([]);
});

test("a look that finds one new thing keeps the ones found before, once each, until they are old", () => {
  const item = (url: string, date: string, title = "") => ({ url, date, title });
  const kept: ReturnType<typeof item>[] = remembered([item("a", "2026-12-01", "old words"), item("b", "2026-08-01")], [item("c", "2026-12-20"), item("a", "2026-12-01", "new words")], "2026-12-25", 90);
  expect(kept.map((i) => [i.url, i.title])).toEqual([["c", ""], ["a", "new words"]]);
  expect(remembered([], [], "2026-12-25", 90)).toEqual([]);
});
