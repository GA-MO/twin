import { expect, test } from "bun:test";
import { cpSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { findChrome } from "../lib/chrome.ts";
import { sandbox } from "./harness.ts";
import { brokenSince, Surface, surfaceNow } from "./surface.ts";

const KEPT = join(import.meta.dir, "mods");
const versions = readdirSync(KEPT);

for (const version of versions) {
  const dir = join(KEPT, version);

  test(`nothing that mods of ${version} rely on was removed, renamed or made narrower`, () => {
    expect(brokenSince(Surface.parse(JSON.parse(readFileSync(join(dir, "surface.json"), "utf8"))), surfaceNow())).toEqual([]);
  });

  test(`every mod written for ${version} still loads and draws`, () => {
    const s = sandbox("twin-mods-kept-");
    try {
      const ok = (args: string[]) => {
        const r = s.twin(args, "", { TWIN_LANG: "en" });
        if (r.code) throw new Error(`${args.join(" ")}: ${r.err || r.out}`);
        return r.out;
      };
      ok(["setup", "nova", "--no-schedule", "--no-doctor", "--no-sync"]);
      for (const name of readdirSync(dir).filter((f) => f !== "surface.json")) cpSync(join(dir, name), join(s.repo, "profile", name), { recursive: true });
      ok(["sync", "notes"]);
      const pages = readdirSync(join(dir, "pages")).filter((n) => existsSync(join(dir, "pages", n, "page.ts")));
      const tried = ok(["page", "try"]);
      expect(tried).not.toContain("⚠");
      expect(tried.match(/^- works/gm) ?? []).toHaveLength(pages.length);
      for (const look of readdirSync(join(dir, "looks"))) {
        ok(["profile", `look=${look}`]);
        if (findChrome()) ok(["look", "draw", look]);
      }
      expect(ok(["look"])).not.toContain("⚠");
      ok(["sync"]);
      const kept = (id: string) => JSON.parse(readFileSync(join(s.repo, "state/brief", `${id}.json`), "utf8"));
      for (const page of pages) for (const [, source] of readFileSync(join(dir, "pages", page, "page.ts"), "utf8").matchAll(/^ {4}(\w+): \{ everyMinutes/gm)) expect(`${source} ${kept(`${page}.${source}`).status}`).toBe(`${source} ${source === "down" ? "error" : "ok"}`);
      expect(s.twin(["_mod", "act", "everything", "double"], "21").out.trim()).toBe(`{"value":42}`);
      for (const times of [1, 2]) expect(s.twin(["_mod", "act", "everything", "count"], "null").out.trim()).toBe(`{"value":${times}}`);
    } finally {
      s.remove();
    }
  }, 120_000);
}

test("a renamed field, a narrower value and an input that asks for more are each named", () => {
  const now = surfaceNow();
  const changed: Surface = structuredClone(now);
  const edit = (way: "gives" | "takes", name: string, change: (text: string) => string) => (changed[way][name] = JSON.parse(change(JSON.stringify(changed[way][name]))));
  edit("gives", "data jobs", (t) => t.replaceAll('"title"', '"name"'));
  edit("gives", "data disk", (t) => t.replace('"free":{"type":"number"}', '"free":{"type":"string"}'));
  edit("takes", "action note.add", (t) => t.replace('"required":["title"', '"required":["title","due"'));
  expect(brokenSince(now, now)).toEqual([]);
  expect(brokenSince(now, changed)).toEqual(["data jobs[].title is gone", "data jobs[].steps.title is gone", "data disk.free was number and is string", "action note.add.due must be given now"]);
});
