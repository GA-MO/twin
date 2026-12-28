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
      const isDrawnHere = !(process.platform !== "darwin" && process.env["CI"]);
      for (const look of isDrawnHere ? readdirSync(join(dir, "looks")) : []) {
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
  }, 400_000);
}

const STYLES = `(() => {
  const props = ["display", "position", "visibility", "opacity", "padding", "marginTop", "marginBottom", "fontSize", "lineHeight", "fontWeight", "textAlign", "flexDirection", "justifyContent", "alignItems", "minWidth", "height", "borderRadius", "color", "backgroundColor", "webkitLineClamp"];
  const room = document.querySelector(".w-own .tw-turn");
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

const KIT = `import("./_twin/kit.js").then((k) => {
  const at = new Date(2026, 1, 3, 4, 5).getTime(), day = (n) => k.dayOf(new Date(Date.now() + n * 86400000));
  return {
    count: k.count(1234567.6), short: [k.short(999999), k.short(1234567)], signed: [k.signed(5), k.signed(-1234), k.signed(0)],
    some: [k.some(1, "cup"), k.some(2, "cup"), k.some(3, "day off", "days off")], list: [k.list(["a"]), k.list(["a", "b"]), k.list(["a", "b", "c", "d"])],
    clock: k.clock(at), hourText: k.hourText(7), dayOf: k.dayOf(new Date(at)), dayText: k.dayText("2026-02-03"),
    daysUntil: [k.daysUntil(day(3)), k.daysUntil(day(-2))], daysSince: [k.daysSince(day(-2)), k.daysSince(day(3))],
    ago: [10e3, 5 * 60e3, 3 * 3600e3, 2 * 86400e3, 86400e3].map((ms) => k.ago(Date.now() - ms)),
  };
})`;

const DRAWN = `document.readyState + " " + [...document.querySelectorAll(".w")].map((w) => w.className + ": " + w.querySelector(".front").className + " " + w.innerText).join(" | ")`;
const Places = z.record(z.string(), z.record(z.string(), z.array(z.number())));
const RECTS = `Object.fromEntries([...document.querySelectorAll(".w .tw-turn, .heading h2")].map((el) => { const { x, y, width, height } = el.getBoundingClientRect(); return [el.matches("h2") ? "# " + el.textContent : el.parentElement.getAttribute("aria-label"), [x + scrollX, y + scrollY, el.matches("h2") ? 0 : width, height].map(Math.round)]; }))`;

for (const version of versions.filter((v) => existsSync(join(KEPT, v, "pages/shelf"))))
  test.skipIf(findChrome() === null)(`the widgets of ${version} have the size and the place they had, at three widths, and still work`, async () => {
    const f = webFixture("twin-mods-places-");
    for (const page of ["groups", "shelf"]) cpSync(join(KEPT, version, "pages", page), join(f.repo, "profile/pages", page), { recursive: true });
    f.twin(["profile", "language=en"]);
    f.twin(["sync", "shelf.rate"]);
    const web = await f.serve();
    try {
      await withTab({ width: 1280, height: 800 }, async (tab) => {
        const now: Record<string, unknown> = {};
        for (const page of ["groups", "shelf"])
          for (const width of [375, 768, 1280]) {
            await tab.resize({ width, height: 800 });
            await tab.go(`${web.url}/my/${page}`);
            expect((await tab.until(`document.querySelectorAll(".w .front:not(.wait):not(.sorry)").length === 4`, true, 20_000)) || (await tab.runInside(DRAWN).catch(String))).toBe(true);
            now[`${page} ${width}`] = await tab.runInside(RECTS);
          }
        same(join(KEPT, version, "places.json"), Places, now);
        same(join(KEPT, version, "styles.json"), Styles, await tab.runInside(STYLES));
        expect(await tab.runInside(`[document.querySelector(".w-list").dataset.started, document.querySelector(".w-own .front").innerText.includes("<b>as written</b>")]`)).toEqual(["yes", true]);
        same(join(KEPT, version, "kit.json"), z.json(), await tab.runInside(KIT));
        await tab.runInside(`document.querySelector(".w-cups .add").click()`);
        expect(await tab.until(`document.querySelector(".w-cups .add").textContent === "1"`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .goal").click()`);
        expect(await tab.until(`!!document.querySelector(".w-cups .tw-form input")`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .tw-form input").value = "12", document.querySelector(".w-cups .tw-form .tw-done").click()`);
        expect(await tab.until(`!document.querySelector(".w-cups .tw-form") && document.querySelector(".w-cups .goal").textContent === "Goal 12"`, true)).toBe(true);
        await tab.runInside(`document.querySelector(".w-cups .bad").click()`);
        expect(await tab.until(`document.querySelector(".w-cups").dataset.ran === "no" && document.querySelector(".w-cups .why").textContent.length > 0`, true)).toBe(true);
      });
    } finally {
      await web.stop();
      f.remove();
    }
  }, 120_000);

for (const version of versions.filter((v) => existsSync(join(KEPT, v, "pages/nest"))))
  test.skipIf(findChrome() === null)(`what an owner of ${version} arranged, remembered and drew with the character is there`, async () => {
    const f = webFixture("twin-mods-nest-");
    cpSync(join(KEPT, version, "pages"), join(f.repo, "profile/pages"), { recursive: true });
    f.twin(["profile", "language=th"]);
    const web = await f.serve();
    try {
      await withTab({ width: 1280, height: 800 }, async (tab) => {
        const inside = (code: string) => tab.runInside(code);
        const comes = (code: string) => tab.until(code, true);
        await tab.go(`${web.url}/my/nest`);
        expect(await tab.until(`document.querySelectorAll("#grid .front:not(.wait):not(.sorry)").length === 3`, true, 20_000)).toBe(true);
        expect(await tab.run(`[...document.querySelectorAll("nav a[href^='/my/']")].map((a) => a.textContent).slice(0, 2)`)).toEqual(["Tea", "Nest"]);
        expect(await inside(`[...document.querySelectorAll("#grid .w, #grid h2")].map((e) => e.matches("h2") ? "# " + e.textContent : e.getAttribute("aria-label"))`)).toEqual(["Bed", "# Mine", "Three", "One"]);
        expect(await inside(`[document.querySelector(".w-three").offsetWidth, document.querySelector(".cup").textContent, document.querySelector(".w-one .tw-back").textContent.includes("Counts cups."), document.querySelector(".w-one pre").textContent]`)).toEqual([178, "5", true, 'keep("cups", 6)']);
        expect(await comes(`document.querySelector(".w-one .tw-worker img").naturalWidth > 0 && document.querySelector(".w-one .tw-face").offsetWidth === 40`)).toBe(true);
        expect(await inside(`getComputedStyle(document.querySelector(".w-one .tw-face")).getPropertyValue("--at")`)).toBe("-1.3s");
        expect(await comes(`!!document.querySelector(".w-bed .companion")`)).toBe(true);
        await inside(`document.querySelector(".call").click()`);
        expect(await comes(`!!document.querySelector(".companion .tw-ask")`)).toBe(true);
        await inside(`document.querySelector(".cup").click()`);
        expect(await comes(`document.querySelector(".cup").textContent === "6"`)).toBe(true);
        await inside(`document.querySelector(".taken").click()`);
        expect(await comes(`document.querySelector(".w-one").dataset.taken?.includes("twin's own")`)).toBe(true);
        await inside(`document.querySelector(".free").click(), document.querySelector(".w-three .tw-form input").value = "123456789", document.querySelector(".w-three .tw-form .tw-done").click()`);
        expect(await comes(`document.querySelector(".w-three").dataset.n === "123456789"`)).toBe(true);
        expect(await inside(`import("./_twin/kit.js").then((k) => [k.ago(Date.now() - 180000), k.ago(Date.now() - 5 * 86400000), k.list(["ก", "ข", "ค", "ง"]), /3 Feb$/.test(k.dayText("2026-02-03"))])`)).toEqual(["3 min", "5 days", "ก, ข and 2 more", true]);
      });
    } finally {
      await web.stop();
      f.remove();
    }
  }, 60_000);

const READY_IN_DOCS = /Ready classes: (.*?)\. Classes that start/s;
test.skipIf(findChrome() === null)("a name the guide calls the owner's looks like nothing until the owner styles it, and a list keeps its place", async () => {
  const f = webFixture("twin-mods-names-");
  const guide = readFileSync(join(import.meta.dir, "../.claude/skills/mod/widgets.md"), "utf8");
  const ready = [...(READY_IN_DOCS.exec(guide)?.[1] ?? "").matchAll(/`([\w-]+)`/g)].map((m) => m[1]);
  const names = surfaceNow().taken.filter((name) => !ready.includes(name) && !["w", "front", "sorry", "companion"].includes(name));
  expect(ready).toContain("clip3");
  f.write("profile/pages/names/page.ts", `import { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Names" });\n`);
  f.write("profile/pages/names/layout.js", `export const layout = ["all"];\nexport const options = {};\n`);
  f.write("profile/pages/names/widgets/all.css", ".w-all .list{height:100px;overflow:auto}\n");
  f.write("profile/pages/names/widgets/all.js", `import { fill, form, html, keep, part } from "../_twin/kit.js";\nexport const title = "All";\nexport const about = { says: "All", reads: "x", keeps: "n" };\nexport const start = (w) => (window.ask = () => form(w, { title: "Ask", fields: [{ name: "n", label: "N", hint: "1" }], note: "x", save: () => null }));\nexport const size = "l";\nexport const keeps = ["n"];\nexport const draw = (w, { kept }) => part(w, [kept.n], () => fill(w.front, html\`<div class="list" data-key="list"><p class="nobody">x</p>\${${JSON.stringify(names)}.map((n) => html\`<p class="\${n}">x</p>\`)}<button>\${kept.n ?? 0}</button></div>\`));\nwindow.more = () => keep("n", 1);\n`);
  const web = await f.serve();
  try {
    await withTab({ width: 1280, height: 800 }, async (tab) => {
      await tab.go(`${web.url}/my/names`);
      expect(await tab.until(`document.querySelectorAll(".list p").length > 10`, true, 20_000)).toBe(true);
      const odd = await tab.runInside(`(() => { const look = (el) => { const c = getComputedStyle(el); return ["position", "display", "visibility", "transform", "margin", "padding", "height", "backgroundColor", "color", "font", "borderRadius", "gridArea"].map((k) => c[k]).join("|"); }; const plain = look(document.querySelector(".nobody")); return [...document.querySelectorAll(".list p")].filter((p) => look(p) !== plain).map((p) => p.className); })()`);
      expect(odd).toEqual([]);
      await tab.runInside(`document.querySelector(".list").scrollTop = 60, window.more()`);
      expect(await tab.until(`document.querySelector(".list button").textContent === "1"`, true)).toBe(true);
      expect(await tab.runInside(`document.querySelector(".list").scrollTop`)).toBe(60);
      await tab.runInside("window.ask()");
      const twins = await tab.runInside(`[...new Set([...document.querySelectorAll(".w, .w *")].filter((el) => !el.closest(".front") || el.matches(".front")).flatMap((el) => [...el.classList]))].filter((name) => !name.startsWith("tw-"))`);
      const states = ["w", "l", "w-all", "front", "turned", "asks", "companion"], behind = ["says", "reads", "keeps"];
      expect(z.array(z.string()).parse(twins).filter((name) => !ready.includes(name) && !states.includes(name) && !behind.includes(name))).toEqual([]);
    });
  } finally {
    await web.stop();
    f.remove();
  }
}, 60_000);

test("every colour a page may use has a value, and every file it may link is there", async () => {
  const f = webFixture("twin-mods-files-");
  f.write("profile/pages/a/page.ts", `import { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "A" });\n`);
  f.write("profile/pages/a/index.html", "<!doctype html>");
  const web = await f.serve();
  try {
    const { mods } = z.object({ mods: z.looseObject({ at: z.string() }) }).parse(await fetch(`${web.url}/api/me`).then((r) => r.json()));
    const file = (name: string) => fetch(`${web.url}${mods.at}a/_twin/${name}`);
    const { files, tokens } = surfaceNow();
    for (const name of files) expect([name, (await file(name)).status]).toEqual([name, 200]);
    const css = await file("twin.css").then((r) => r.text());
    for (const token of tokens) expect([token, /^(initial)?$/.test(css.match(new RegExp(`${token}:([^;}]*)`))?.[1] ?? "")]).toEqual([token, false]);
  } finally {
    await web.stop();
    f.remove();
  }
}, 60_000);

test("a renamed field, a narrower value and an input that asks for more are each named", () => {
  const now = surfaceNow();
  const changed: Surface = structuredClone(now);
  const edit = (way: "gives" | "takes", name: string, change: (text: string) => string) => (changed[way][name] = JSON.parse(change(JSON.stringify(changed[way][name]))));
  edit("gives", "data jobs", (t) => t.replaceAll('"title"', '"name"'));
  edit("gives", "data disk", (t) => t.replace('"free":{"type":"number"}', '"free":{"type":"string"}'));
  edit("takes", "action note.add", (t) => t.replace('"required":["title"', '"required":["title","due"'));
  edit("takes", "action toast", (t) => t.replace('"maxLength":300', '"maxLength":20'));
  edit("takes", "action note.step", (t) => t.replace('"minimum":0', '"minimum":1'));
  edit("takes", "action look.set", (t) => t.replace('"pattern":"', '"pattern":"x'));
  changed.taken.push("card");
  expect(brokenSince(now, now)).toEqual([]);
  expect(brokenSince(now, changed).map((l) => l.replace(/(pattern was) .*/, "$1 PATTERN"))).toEqual(["data jobs[].title is gone", "data jobs[].steps.title is gone", "data disk.free was number and is string", "action toast.text takes less: maxLength was 300 and is 20", "action look.set.look takes less: pattern was PATTERN", "action note.add.due must be given now", "action note.step.index takes less: minimum was 0 and is 1", "class card is new and can be a name of the owner's: start it with tw-"]);
});
