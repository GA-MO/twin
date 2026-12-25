import { expect, test } from "bun:test";
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { findChrome, withTab } from "../lib/chrome.ts";
import { sandbox } from "./harness.ts";
import { webFixture } from "./web-fixture.ts";
import { brokenSince, READY, Surface, surfaceNow } from "./surface.ts";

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
      for (const name of readdirSync(dir).filter((f) => !f.endsWith(".json") || f === "buttons.json" || f === "theme.json")) cpSync(join(dir, name), join(s.repo, "profile", name), { recursive: true });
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

const STYLES = `(() => {
  const props = ["display", "position", "visibility", "opacity", "padding", "marginTop", "marginBottom", "fontSize", "lineHeight", "fontWeight", "textAlign", "flexDirection", "justifyContent", "alignItems", "minWidth", "height", "borderRadius", "color", "backgroundColor", "webkitLineClamp"];
  const room = document.querySelector(".w-own .turn");
  return Object.fromEntries(${JSON.stringify([...READY.map((name) => `div.${name}`), "h2", "h3"])}.map((kind) => {
    const [tag, name = ""] = kind.split(".");
    const el = Object.assign(document.createElement(tag), { className: name });
    room.append(el);
    const now = getComputedStyle(el), all = props.map((p) => now[p]);
    el.remove();
    return [kind, all];
  }));
})()`;
const Styles = z.record(z.string(), z.array(z.string()));
function same<T>(file: string, shape: z.ZodType<T>, now: unknown) {
  if (process.env.KEEP_BASELINE === "1" && !existsSync(file)) writeFileSync(file, `${JSON.stringify(shape.parse(now))}\n`);
  expect(shape.parse(now)).toEqual(shape.parse(JSON.parse(readFileSync(file, "utf8"))));
}

const Places = z.record(z.string(), z.record(z.string(), z.array(z.number())));
const RECTS = `Object.fromEntries([...document.querySelectorAll(".w .turn, .heading h2")].map((el) => { const { x, y, width, height } = el.getBoundingClientRect(); return [el.matches("h2") ? "# " + el.textContent : el.parentElement.getAttribute("aria-label"), [x + scrollX, y + scrollY, width, height].map(Math.round)]; }))`;

for (const version of versions.filter((v) => existsSync(join(KEPT, v, "pages/shelf"))))
  test.skipIf(findChrome() === null)(`the widgets of ${version} have the size and the place they had, at three widths, and still work`, async () => {
    const f = webFixture("twin-mods-places-");
    for (const page of ["groups", "shelf"]) cpSync(join(KEPT, version, "pages", page), join(f.repo, "profile/pages", page), { recursive: true });
    f.twin(["sync", "shelf.rate"]);
    const web = await f.serve();
    try {
      await withTab({ width: 1280, height: 800 }, async (tab) => {
        const now: Record<string, unknown> = {};
        for (const page of ["groups", "shelf"])
          for (const width of [375, 768, 1280]) {
            await tab.resize({ width, height: 800 });
            await tab.go(`${web.url}/my/${page}`);
            expect(await tab.until(`document.querySelectorAll(".w .front:not(.wait):not(.sorry)").length === 4`, true, 20_000)).toBe(true);
            now[`${page} ${width}`] = await tab.runInside(RECTS);
          }
        same(join(KEPT, version, "places.json"), Places, now);
        same(join(KEPT, version, "styles.json"), Styles, await tab.runInside(STYLES));
        expect(await tab.runInside(`[document.querySelector(".w-list").dataset.started, document.querySelector(".w-own .front").innerText.includes("<b>as written</b>")]`)).toEqual(["yes", true]);
        await tab.runInside(`document.querySelector(".w-cups .add").click()`);
        expect(await tab.until(`document.querySelector(".w-cups .add").textContent === "1"`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .goal").click()`);
        expect(await tab.until(`!!document.querySelector(".w-cups .form input")`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .form input").value = "12", document.querySelector(".w-cups .form .done").click()`);
        expect(await tab.until(`!document.querySelector(".w-cups .form") && document.querySelector(".w-cups .goal").textContent === "Goal 12"`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .bad").click()`);
        expect(await tab.until(`document.querySelector(".w-cups").dataset.ran === "false" && document.querySelector(".w-cups .why").textContent.length > 0`, true)).toBe(true);
      });
    } finally {
      await web.stop();
      f.remove();
    }
  }, 120_000);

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
