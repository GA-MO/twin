import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { findChrome } from "../lib/chrome.ts";
import { sandbox, type Sandbox } from "./harness.ts";

const SKILL = join(import.meta.dir, "../.claude/skills/mod");
const EXAMPLES = join(SKILL, "examples");
const { behind, NO_FIX, remembered, touched, updateFor } = await import(join(EXAMPLES, "dev/match.js"));

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("sv-SE");
const found = { package: "next", url: "https://next.dev/a", date: day(-3) };
const FOUND = {
  home: {
    gold: { buy: 58_300, sell: 58_500, round: "1" },
    goldDays: [{ date: day(-1), price: 58_000 }, { date: day(0), price: 58_500 }],
    air: { place: "Bangkok", pm: 19, hour: 11, best: { hour: 16, pm: 14, isTomorrow: false } },
    npm: { package: "hono", downloads: [{ day: day(-2), downloads: 10 }, { day: day(-1), downloads: 20 }] },
    gigs: { items: [{ title: "Small Band", venue: "Blue Door", day: day(1), url: "https://gigs.example/a" }, { title: "Two <b>", venue: "Hall", day: day(2), url: "https://gigs.example/b" }] },
  },
  dev: {
    holes: { items: [{ ...found, title: "Read any file", danger: "high", since: null, fixed: ["16.5.2"] }] },
    releases: { items: [{ ...found, title: "Next 17", version: "17.0.0", news: "Faster builds", breaks: true }] },
    installed: [{ package: "next", project: "shop", version: "16.4.0" }],
    servers: [{ port: 3000, pid: 1, project: "shop", folder: "shop", since: "01:00" }],
    checks: [{ repo: "shop", name: "test", title: "Round once", branch: "main", url: "https://github.com/a/shop", at: Date.now(), state: "red" }],
  },
};
const idsIn = async (name: string): Promise<string[]> => (await import(join(EXAMPLES, name, "layout.js"))).layout;

async function inSandbox(work: (s: Sandbox, ok: (...args: string[]) => string, refused: (...args: string[]) => string) => void | Promise<void>) {
  const s = sandbox("twin-mod-examples-");
  const run = (args: string[]) => s.twin(args, "", { TWIN_LANG: "en" });
  const ok = (...args: string[]) => {
    const r = run(args);
    if (r.code) throw new Error(`${args.join(" ")}: ${r.err || r.out}`);
    return r.out;
  };
  const refused = (...args: string[]) => {
    const r = run(args);
    if (!r.code) throw new Error(`${args.join(" ")} went through: ${r.out}`);
    return r.err;
  };
  try {
    ok("setup", "nova", "--no-schedule", "--no-doctor", "--no-sync");
    s.git(s.repo, "init", "-q");
    await work(s, ok, refused);
  } finally {
    s.remove();
  }
}

test("each page an owner starts from has two files for a widget and a line in the list", async () => {
  const list = readFileSync(join(SKILL, "widgets.md"), "utf8");
  for (const name of readdirSync(EXAMPLES)) {
    const ids = await idsIn(name);
    expect(readdirSync(join(EXAMPLES, name, "widgets")).sort()).toEqual(ids.flatMap((id) => [`${id}.css`, `${id}.js`]).sort());
    for (const id of ids) expect(list).toContain(`| \`${name}\` \`${id}\` |`);
  }
});

test("the finished pages draw every widget with data under any name, and one that breaks is named", () =>
  inSandbox((s, ok) => {
    s.write(`notes/${day(-1)}-steps.md`, "---\nkind: todo\nstatus: started\n---\n\n# Coupons\n\nThe total is wrong.\n\n## Steps\n\n- [x] One\n- [ ] Two\n");
    for (const [name, sources] of Object.entries(FOUND)) {
      ok("page", "draft", `my-${name}`, name);
      const at = new Date().toISOString();
      for (const [source, data] of Object.entries(sources)) s.write(`state/brief/draft-my-${name}.${source}.json`, JSON.stringify({ name: `draft-my-${name}.${source}`, title: source, order: 950, ranAt: at, dir: `state/draft-my-${name}.${source}/`, inBrief: false, status: "ok", okAt: at, body: "", owned: [], items: [], data }));
      ok("page", "keep", `my-${name}`);
      expect(JSON.parse(ok("page", "data", `collector:my-${name}.${Object.keys(sources)[0]}`)).data).toEqual(Object.values(sources)[0]);
    }
    const tried = ok("page", "try");
    expect(tried).not.toContain("⚠");
    expect(tried.match(/^- works/gm) ?? []).toHaveLength(2);
    s.write("profile/pages/my-home/widgets/npm.js", 'export const title = "npm"; export const size = "m"; export function draw() { throw new Error("no numbers"); }');
    s.write("profile/pages/my-dev/widgets/step.js", 'export const title = "Step"; export const size = "s"; export const about = { says: "x", reads: "notes" }; export const draw = () => {}; export function start() { throw new Error("no start"); }');
    const broken = ok("page", "try");
    for (const line of ["⚠ Home: npm: no numbers", "⚠ Dev: Step: no start"]) expect(broken).toContain(line);
    expect(broken).not.toContain("- works");
  }), 120_000);

test("a draft is a copy that hears nothing, and using it keeps what the page had, its memory included", () =>
  inSandbox((s, ok, refused) => {
    const home = (rel: string) => join(s.repo, "profile/pages/home", rel);
    const read = (rel: string) => readFileSync(home(rel), "utf8");
    const widget = (page: string, id: string) => {
      s.write(`profile/pages/${page}/widgets/${id}.js`, `import { fill, html, part } from "../_twin/kit.js";\nexport const title = "${id}";\nexport const size = "s";\nexport const draw = (w) => part(w, 1, () => fill(w.front, html\`<p>${id}</p>\`));\n`);
      s.write(`profile/pages/${page}/widgets/${id}.css`, "");
    };
    const layout = (page: string, ids: string[], options = "{}") => s.write(`profile/pages/${page}/layout.js`, `export const layout = ${JSON.stringify(ids)};\nexport const options = ${options};\n`);
    const heard = join(s.work, "heard");
    ok("page", "draft", "home");
    widget("draft-home", "tea");
    layout("draft-home", ["tea"]);
    s.write("profile/pages/draft-home/page.ts", `import { appendFileSync } from "node:fs";\nimport { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Home", uses: [], on: { "note.added": () => appendFileSync(${JSON.stringify(heard)}, "x") } });\n`);
    ok("page", "keep", "home");
    s.write("profile/pages/home/store/cups.json", "3");
    ok("sync");

    expect(refused("page", "draft", "home", "dev")).toContain("there is a page home already");
    expect(refused("page", "keep", "home")).toContain("there is no draft");
    ok("page", "draft", "home");
    expect(refused("page", "draft", "home")).toContain("already");
    expect(ok("page")).toContain("draft-home");
    ok("sync");
    s.write("notes/2026-01-02-milk.md", "---\nkind: todo\n---\n# Buy milk\n");
    ok("sync");
    expect(readFileSync(heard, "utf8")).toBe("x");

    widget("draft-home", "cake");
    layout("draft-home", ["tea", "new"], '{ a: { widget: "cake", says: "Cake" } }');
    expect(refused("page", "keep", "home")).toContain("layout.js still has options");
    layout("draft-home", ["cake"]);
    expect(refused("page", "keep", "home")).toContain("page keep home widgets/tea.js");
    layout("draft-home", ["tea", "cake"]);
    s.write("profile/pages/draft-home/widgets/tea.css", ".w-tea{color:red}");
    expect(refused("page", "keep", "home")).toContain("widgets/tea.css");
    s.write("profile/pages/draft-home/widgets/tea.css", "");
    s.write("profile/pages/home/widgets/tea.css", "");
    s.write("profile/pages/draft-home/store/cups.json", "9");
    s.write("profile/pages/draft-home/store/slices.json", "1");
    const kept = ok("page", "keep", "home");
    expect(kept).toContain("added: widgets/cake.");
    expect(kept).toContain("only for trying: store/slices.json");
    expect(kept).toContain("changed: layout.js");
    expect([read("store/cups.json"), read("store/slices.json"), read("layout.js").includes("cake")]).toEqual(["3", "1", true]);
    expect(existsSync(join(s.repo, "profile/pages/draft-home"))).toBe(false);
    expect(ok("mod", "log", "home")).toContain(`before "add cake"`);

    const order = "profile/pages/home/store/twin.order.json", arranged = (ids: string[]) => s.write(order, JSON.stringify({ twin: 1, at: 1, value: { base: ["tea", "cake"], order: ids, renamed: {}, off: [], at: 1 } }));
    arranged(["# Food", "cake", "# Drink", "tea"]);
    ok("page", "draft", "home");
    widget("draft-home", "milk");
    layout("draft-home", ["# Food", "cake", "# Drink", "tea", "milk"]);
    arranged(["# Drink", "tea", "# Mine", "cake"]);
    ok("page", "keep", "home");
    expect(JSON.parse(read("store/twin.order.json")).value.order).toEqual(["# Drink", "tea", "milk", "# Mine", "cake"]);
    ok("page", "draft", "home");
    layout("draft-home", ["cake", "tea", "milk"]);
    ok("page", "keep", "home");
    expect(JSON.parse(read("store/twin.order.json")).value.base).toEqual(["# Food", "cake", "# Drink", "tea", "milk"]);

    ok("page", "draft", "home");
    s.write("profile/pages/home/page.css", "html{background:#fff}");
    widget("draft-home", "pie");
    layout("draft-home", ["tea", "cake", "pie"]);
    expect(refused("page", "keep", "home")).toContain("was changed after this draft was started");
    ok("page", "drop", "home");
    expect(read("page.css")).toBe("html{background:#fff}");
    expect(ok("page")).not.toContain("draft-home");
  }), 180_000);

test("a copy costs nothing twice, and using it brings what it found, but nothing that was cleared meanwhile", () =>
  inSandbox((s, ok, refused) => {
    const runs = join(s.work, "runs"), events = join(s.work, "events");
    const page = (folder: string, price: string, more = "") =>
      s.write(`profile/pages/${folder}/page.ts`, `import { appendFileSync } from "node:fs";\nimport { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Home", on: { "collector.failed": ({ collector }) => appendFileSync(${JSON.stringify(events)}, collector.name + "\\n") }, sources: { price: { everyMinutes: 1440, run: async () => { appendFileSync(${JSON.stringify(runs)}, import.meta.dir.split(/[\\\\/]/).at(-1) + "\\n"); ${price} } }${more} } });\n`);
    const lines = (file: string) => (existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : []);
    const priceOf = (folder: string) => JSON.parse(ok("page", "data", `collector:${folder}.price`)).data;
    page("home", "return { price: 1 };", ', rain: { everyMinutes: 1440, run: async () => 2 }');
    s.write("profile/pages/home/index.html", "<!doctype html><p>hi</p>");
    s.write("profile/pages/home/store/trip.json", "1");
    ok("sync");
    ok("page", "draft", "home");
    expect(priceOf("draft-home")).toEqual({ price: 1 });
    page("draft-home", 'throw new Error("closed");');
    ok("sync", "draft-home.price");
    ok("sync");
    expect(lines(events)).toEqual([]);
    expect(refused("page", "keep", "home")).toContain("page.ts:rain");
    page("draft-home", "return { rows: [2] };", ', rain: { everyMinutes: 1440, run: async () => 2 }');
    ok("sync", "draft-home.price");
    s.write("state/brief/draft-home.price.json", readFileSync(join(s.repo, "state/brief/draft-home.price.json"), "utf8").replace(/"ranAt": ?"[^"]*"/, '"ranAt": "2020-01-01T00:00:00.000Z"'));
    ok("daily");
    expect(lines(runs)).toEqual(["home", "draft-home", "draft-home"]);
    ok("sync", "draft-home.price");
    rmSync(join(s.repo, "profile/pages/home/store/trip.json"));
    ok("page", "keep", "home");
    expect(priceOf("home")).toEqual({ rows: [2] });
    expect(existsSync(join(s.repo, "profile/pages/home/store/trip.json"))).toBe(false);
    expect(readdirSync(join(s.repo, "state/brief")).filter((f) => f.startsWith("draft-"))).toEqual([]);
  }), 180_000);

const hole = { since: "15.0.0", fixed: ["15.4.9", "15.5.31", "16.5.2"] };
test.each([
  ["16.5.1", "16.5.2"], ["16.5.2", null], ["16.6.0", null], ["16.4.0", "16.5.2"], ["15.4.8", "15.4.9"], ["15.4.10", null], ["15.5.4", "15.5.31"], ["14.2.3", null], ["17.0.0", null], ["15.2.0", "15.4.9"], ["15.6.0", null],
])("a project on %s is told to go to %s", (version, to) => expect(updateFor(version, hole)).toBe(to));

test("without a first version every older one is in danger, and one without a fix still counts", () => {
  expect(updateFor("1.0.0", { since: null, fixed: ["1.0.4"] })).toBe("1.0.4");
  expect(updateFor("1.0.0", { since: "1.0.0", fixed: [] })).toBe(NO_FIX);
  expect(updateFor("1.0.0", { since: "2.0.0", fixed: [] })).toBe(null);
});

test("holes of one package are one update, to the newest fix, and what touches a project comes first", () => {
  const of = (name: string, danger: string, more = {}) => ({ package: name, danger, since: null, fixed: ["2.0.0"], url: `https://x.dev/${name}/${danger}`, title: danger, ...more });
  const list: { package: string; hits: { to: string }[]; holes: unknown[]; first: { danger: string } }[] = touched([of("a", "critical"), of("b", "low"), of("b", "high", { fixed: ["2.1.0"] }), of("b", "moderate", { since: "3.0.0" })], [{ package: "b", project: "shop", version: "1.6.0" }]);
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

test("a whole page starts with room for three drawings and its own name, and what the owner put in stays, which is said", () =>
  inSandbox((s, ok) => {
    ok("page", "draft", "my-weddings", "whole");
    const at = (file: string) => join(s.repo, "profile/pages", file);
    expect(existsSync(at("draft-my-weddings/layout.js"))).toBe(false);
    expect(readFileSync(at("draft-my-weddings/page.ts"), "utf8")).toContain('title: "My weddings"');
    if (findChrome()) expect(ok("page", "look", "draft-my-weddings", "b")).toContain("draft-my-weddings-b-1280.png");
    expect(ok("page", "keep", "my-weddings")).toContain("with a tab of its own");
    s.write("profile/pages/my-weddings/store/list.json", "5");
    ok("page", "draft", "my-weddings");
    s.write("profile/pages/draft-my-weddings/store/list.json", "9");
    s.write("profile/pages/draft-my-weddings/index.html", "<!doctype html><h1>New</h1>");
    expect(ok("page", "keep", "my-weddings", "index.html")).toContain("memory that was not taken: store/list.json");
    expect(readFileSync(at("my-weddings/store/list.json"), "utf8")).toBe("5");
  }), 120_000);
