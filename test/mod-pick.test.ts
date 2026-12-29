import { expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";

const { carried, carriedLast } = await import("../lib/arranged.ts");
const { headingFrom, moved, movedGroup, ordered, renamedNow, rowsOf, woven } = await import(join(import.meta.dir, "../web/widgets/order.js"));

const ROLL = `import { fill, from, html, press, run } from "../_twin/kit.js";
export const title = "Roll";
export const size = "m";
export const keeps = ["roll"];
export const draw = (w, { jobs, sources: { rate } }) => from(w, rate, [jobs], (now) => {
  fill(w.front, html\`<p>\${now.price} \${jobs.length}</p><button>go</button>\`);
  press(w, "button", () => run(w, "open", { page: "live" }));
});
`;
const PAGE = `import { definePage } from "../../../lib/page.ts";
export default definePage({ title: "Desk", uses: ["jobs", "notes"], can: ["open"], sources: { rate: { everyMinutes: 60, run: async () => ({ price: 1 }) } } });
`;

type Said = { code: number; out: string; err: string };
async function desk(work: (s: Sandbox, page: (...args: string[]) => Said, pageIn: (chat: string, ...args: string[]) => Said) => void | Promise<void>) {
  const s = sandbox("twin-mod-pick-");
  const runIn = (chat: string, ...args: string[]) => s.twin(args, "", { TWIN_LANG: "en", CLAUDE_CODE_SESSION_ID: chat });
  const run = (...args: string[]) => runIn("", ...args);
  try {
    expect(run("setup", "nova", "--no-schedule", "--no-doctor", "--no-sync").code).toBe(0);
    s.git(s.repo, "init", "-q");
    expect(run("page", "draft", "desk").code).toBe(0);
    const at = "profile/pages/draft-desk";
    s.write(`${at}/widgets/roll.js`, ROLL);
    s.write(`${at}/widgets/roll.css`, "");
    s.write(`${at}/page.ts`, PAGE);
    s.write(`${at}/layout.js`, `export const layout = ["roll"];\nexport const options = {};\n`);
    const kept = run("page", "keep", "desk");
    expect(kept.err).toBe("");
    await work(s, (...args) => run("page", ...args), (chat, ...args) => runIn(chat, "page", ...args));
  } finally {
    s.remove();
  }
}

test("what only a widget off the page shows is not looked up until it is back, unless the owner asks", () =>
  desk((s, page) => {
    const sync = (...args: string[]) => s.twin(["sync", ...args], "", { TWIN_LANG: "en" }).out;
    const order = (off: string[]) => s.write("profile/pages/desk/store/twin.order.json", JSON.stringify({ twin: 1, at: 1, value: { base: ["roll", "list"], order: ["roll", "list"], off, at: 1 } }));
    const file = join(s.repo, "state/brief/desk.rate.json");
    s.write("profile/pages/desk/widgets/list.js", `export const title = "List";\nexport const size = "s";\nexport const draw = () => {};\n`);
    s.write("profile/pages/desk/layout.js", `export const layout = ["roll", "list"];\nexport const options = {};\n`);
    rmSync(file, { force: true });
    order(["roll", "gone"]);
    sync();
    expect(existsSync(file)).toBe(false);
    expect(page().out).toContain("taken off the page by the owner: roll");
    s.write("state/brief/desk.rate.json", JSON.stringify({ name: "desk.rate", title: "Rate", order: 950, ranAt: "2026-01-01T00:00:00.000Z", dir: "state/desk.rate/", inBrief: false, status: "error", why: "closed", body: "", owned: [], items: [] }));
    const brief = () => s.twin(["brief"], "", { TWIN_LANG: "en" }).out;
    expect(brief()).not.toContain("desk.rate");
    order([]);
    expect(brief()).toContain("desk.rate failed");
    rmSync(file);
    order(["list"]);
    sync();
    expect(existsSync(file)).toBe(true);
    rmSync(file);
    order(["roll"]);
    sync("desk.rate");
    expect(existsSync(file)).toBe(true);
    rmSync(file);
    s.write("profile/pages/desk/page.ts", PAGE.replace("sources:", 'on: { "collector.ok": () => {} }, sources:'));
    sync();
    expect(existsSync(file)).toBe(true);
  }), 60_000);

test("a list of widgets that cannot be read is never used, and says why", () =>
  desk((s, page) => {
    expect(page("draft", "desk").code).toBe(0);
    const layout = (says: string, top = "") => s.write("profile/pages/draft-desk/layout.js", `${top}export const layout = ["roll", "new"];\nexport const options = { a: { widget: "roll", says: ${JSON.stringify(says)} } };\n`);
    layout("What to import today", "// import nothing\n");
    expect(page("keep", "desk", "b").err).toContain("it has: a");
    layout("x".repeat(300));
    expect(page("keep", "desk", "a").err).toContain("options.a");
    s.write("profile/pages/draft-desk/layout.js", `export const layout = ["roll"];\nexport const options = { a: { layout: ["new", "roll"], says: "x" } };\n`);
    expect(page("keep", "desk", "a").err).toContain("name the widget itself");
    s.write("profile/pages/draft-desk/layout.js", `export const layout = ["roll", "ghost"];\nexport const options = {};\n`);
    expect(page("keep", "desk").err).toContain("ghost");
    s.write("profile/pages/draft-desk/layout.js", `export const layout = ["# Work", "roll", "# Work"];\nexport const options = {};\n`);
    expect(page("keep", "desk").err).toContain("two groups have the same name");
    layout("ok", `import { x } from "./other.js";\n`);
    expect(page("keep", "desk", "a").err).toContain("it may import nothing");
  }), 60_000);

test("a drawing is picked, cannot be used until it works, and is noted as the owner's taste", () =>
  desk((s, page) => {
    const at = "profile/pages/draft-desk";
    expect(page("draft", "desk").code).toBe(0);
    for (const id of ["big", "small"]) {
      s.write(`${at}/widgets/${id}.js`, `import { fill, html } from "../_twin/kit.js";\nexport const title = "${id}";\nexport const size = "s";\nexport const isDrawing = true;\nexport const draw = (w) => fill(w.front, html\`<p>33.91</p>\`);\n`);
      s.write(`${at}/widgets/${id}.css`, "");
    }
    s.write(`${at}/layout.js`, `export const layout = ["new", "roll"];\nexport const options = { a: { widget: "big", says: "One number" }, b: { widget: "small", says: "Two" } };\n`);
    expect(page("keep", "desk", "a").err).toContain("big is only a drawing");
    expect(page("pick", "desk", "c").err).toContain("it has: a, b");
    expect(page("pick", "desk", "A").out).toContain("make big work");
    expect([existsSync(join(s.repo, at, "widgets/big.js")), existsSync(join(s.repo, at, "widgets/small.js"))]).toEqual([true, false]);
    expect(readFileSync(join(s.repo, "profile/pages/taste.md"), "utf8")).toContain(`desk: picked "One number" · not "Two"`);
    expect(page("keep", "desk").err).toContain("big is only a drawing");
    s.write(`${at}/widgets/big.js`, readFileSync(join(s.repo, at, "widgets/big.js"), "utf8").replace("export const isDrawing = true;\n", ""));
    expect(page("keep", "desk").err).toBe("");
    expect(readFileSync(join(s.repo, "profile/pages/desk/layout.js"), "utf8")).toContain(`["big","roll"]`);
  }), 60_000);

test("a draft belongs to the chat that started it: a second chat hears what the owner is choosing from, and a pick never lands on its drawings", () =>
  desk((s, page, pageIn) => {
    const at = "profile/pages/draft-desk";
    const draws = (id: string, says: string) => {
      s.write(`${at}/widgets/${id}.js`, `import { fill, html } from "../_twin/kit.js";\nexport const title = "${id}";\nexport const size = "s";\nexport const draw = (w) => fill(w.front, html\`<p>1</p>\`);\n`);
      s.write(`${at}/widgets/${id}.css`, "");
      s.write(`${at}/layout.js`, `export const layout = ["roll", "new"];\nexport const options = { a: { widget: "${id}", says: "${says}" } };\n`);
    };
    const isThere = (id: string) => existsSync(join(s.repo, at, `widgets/${id}.js`));
    expect(pageIn("run", "draft", "desk").code).toBe(0);
    draws("air", "Good air to run");
    expect(pageIn("run", "draft", "desk").err).toContain("go on with it");

    const second = pageIn("gold", "draft", "desk").err;
    for (const said of ["another chat", `"Good air to run"`, "page take desk"]) expect(second).toContain(said);
    for (const command of [["pick", "desk", "a"], ["keep", "desk", "a"], ["drop", "desk"]]) expect(pageIn("gold", ...command).err).toContain("another chat");
    expect(isThere("air")).toBe(true);
    s.write(`${at}/widgets/air.js`, "export const title = ;\n");
    expect(pageIn("gold", "keep", "desk", "a").err).toContain("another chat");

    expect(page("take", "desk").err).toContain("only inside a Claude Code session");
    expect(pageIn("gold", "take", "desk").out).toContain(`a: "Good air to run"`);
    draws("gold", "Gold as a line");
    const late = pageIn("run", "pick", "desk", "a").err;
    for (const said of ["another chat", `"Gold as a line"`]) expect(late).toContain(said);
    expect(existsSync(join(s.repo, "profile/pages/taste.md"))).toBe(false);
    expect(pageIn("gold", "pick", "desk", "a").code).toBe(0);
    expect(isThere("gold")).toBe(true);

    expect(pageIn("run", "take", "nothing").err).toContain("there is no draft");
    expect(page("drop", "desk").code).toBe(0);
    expect(pageIn("run", "draft", "desk").code).toBe(0);
  }), 60_000);

test("a draft from before chats were written down belongs to the first chat that goes on with it", () =>
  desk((s, page, pageIn) => {
    const file = join(s.repo, "profile/pages/draft-desk/.draft.json");
    expect(page("draft", "desk").code).toBe(0);
    s.write("profile/pages/draft-desk/.draft.json", JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), chat: undefined }));
    s.write("profile/pages/draft-desk/layout.js", `export const layout = ["roll"];\nexport const options = { a: { layout: ["roll"], says: "As it is" } };\n`);
    const unowned = pageIn("gold", "draft", "desk").err;
    for (const said of [`the owner chooses from a: "As it is"`, "belongs to no chat yet", "page take desk"]) expect(unowned).toContain(said);
    expect(pageIn("run", "pick", "desk", "a").err).toBe("");
    expect(pageIn("gold", "keep", "desk").err).toContain("another chat");
    expect(pageIn("run", "keep", "desk").err).toBe("");
    expect(pageIn("run", "draft", "desk").code).toBe(0);
    s.write("profile/pages/draft-desk/.draft.json", "{");
    expect(pageIn("gold", "take", "desk").err).toContain("belongs to no chat");
    expect(pageIn("gold", "drop", "desk").code).toBe(0);
  }), 60_000);

test("the rows of a page are counted where the grid puts them, with the holes that a large widget leaves", () => {
  const [S, M, L] = [[1, 1], [2, 1], [2, 2]];
  expect(rowsOf([], 6)).toBe(0);
  expect(rowsOf([S], 6)).toBe(1);
  expect(rowsOf([L], 2)).toBe(2);
  expect(rowsOf([M, M, S, L, S], 6)).toBe(3);
  expect(rowsOf([M, M, S, S, L], 6)).toBe(3);
  expect(rowsOf([L, M, M, M, S, S], 6)).toBe(2);
  expect(rowsOf([S, M], 2)).toBe(2);
  expect(rowsOf([S, M, S], 2)).toBe(2);
});

test("using a draft names every power the page gains, so the twin can tell the owner", () =>
  desk((s, page) => {
    const define = (inside: string) => s.write("profile/pages/draft-desk/page.ts", `import { z } from "zod";\nimport { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Desk", ${inside} });\n`);
    expect(page("draft", "desk").code).toBe(0);
    define(`uses: ["jobs", "notes"], can: ["open"], sources: { rate: { everyMinutes: 60, run: async () => ({ price: 1 }) } }, actions: { wipe: { label: "Wipe", confirm: true, run: () => 1 } }`);
    expect(page("keep", "desk").out).toContain("may now do: wipe");
    expect(page("draft", "desk").code).toBe(0);
    define(`uses: ["jobs", "notes", "about"], can: ["open", "link.open"], on: { "day.started": () => {} }, sources: { rate: { everyMinutes: 60, run: async () => ({ price: 1 }) }, news: { ask: "what is new", shape: z.object({ items: z.array(z.object({ title: z.string(), url: z.url(), date: z.iso.date() })) }) } }, actions: { wipe: { label: "Wipe", run: () => 1 } }`);
    const { out } = page("keep", "desk");
    for (const said of ["now reads: about", "may now do: link.open", "Claude will search the internet for: news", "does something by itself on: day.started", "no longer asks before: Wipe"]) expect(out).toContain(said);
  }), 60_000);

test("a widget off the page keeps its place among the others", () => {
  expect(woven(["d", "c", "b", "a"], ["d", "b", "a"])).toEqual(["d", "c", "b", "a"]);
  expect(woven(["a", "# X", "b", "# Y", "c"], ["a", "# Y", "c", "# X"])).toEqual(["a", "# Y", "c", "# X", "b"]);
  expect(woven(["a", "b"], ["b"])).toEqual(["a", "b"]);
  expect(woven(["a", "b"], [])).toEqual(["a", "b"]);
});

test("what the owner arranged while the page was changed is carried onto the new layout, and otherwise the layout is as it was written", () => {
  const before = ["# Court", "dates", "# Office", "hours"], layout = ["# Court", "soon", "later", "# Office", "hours"];
  const saved = (order: string[], renamed = {}) => ({ base: ["dates", "hours"], order, renamed, off: ["hours"], at: 1 });
  expect(carried(layout, before, saved(["# Court", "dates", "# Office", "# Costs", "hours"]))).toEqual({ base: layout, order: ["# Court", "soon", "later", "# Office", "# Costs", "hours"], renamed: {}, off: ["hours"], at: 1 });
  expect(carried(layout, before, saved(["# Desk", "hours", "# Court", "dates"], { "# Desk": "# Office" }))).toMatchObject({ order: ["# Desk", "hours", "# Court", "soon", "later"], renamed: { "# Desk": "# Office" } });
  const kept = saved(["# Court", "dates", "hours"]);
  expect(carried(["dates", "new", "hours"], before, kept)).toBe(kept);
  expect(carried(["# Court", "hours", "# Office", "dates"], before, kept)).toBe(kept);
  expect(carriedLast(["# Court", "hours", "# Office", "dates", "soon"], before, saved(["# Court", "dates", "# Office", "# Costs", "hours"]))).toMatchObject({ order: ["# Court", "dates", "# Office", "soon", "# Costs", "hours"] });
  expect(carriedLast(["dates", "new", "hours"], before, kept)).toBe(kept);
  const named = { base: ["# Work", "a"], order: ["# Office", "a", "# Fun"], renamed: { "# Office": "# Work" }, off: [], at: 1 };
  expect(carried(["# Office", "a", "b"], ["# Office", "a"], named)).toMatchObject({ order: ["# Office", "a", "b", "# Fun"], renamed: {} });
});

test("groups the owner made, named again or removed stay so when the layout grows", () => {
  const base = ["# Work", "a", "b", "# Home", "c"];
  const saved = { base, order: ["# Job", "a", "# Fun", "b", "c"], renamed: { "# Job": "# Work" } };
  expect(ordered(base, saved)).toEqual(saved.order);
  expect(ordered(["# Work", "a", "new", "b", "# Home", "c"], saved)).toEqual(["# Job", "a", "new", "# Fun", "b", "c"]);
  expect(ordered([...base, "new"], saved)).toEqual([...saved.order, "new"]);
  expect(ordered(["# Work", "a", "b", "new", "# Home", "c"], { ...saved, order: ["# Fun", "c", "# Job", "a", "b"] })).toEqual(["# Fun", "c", "# Job", "a", "b", "new"]);
  expect(ordered(["a", "b", "new"], { base: ["a", "b"], order: ["# Fun", "a", "b"] })).toEqual(["# Fun", "a", "b", "new"]);
  expect(ordered(["# Work", "a", "b", "# Mid", "new", "# Home", "c"], saved)).toEqual(["# Job", "a", "# Fun", "b", "c", "# Mid", "new"]);
  expect(ordered(["# Work", "a", "b", "new", "# Home", "c"], { ...saved, order: ["# Job", "a", "# Fun", "c", "b"] })).toEqual(["# Job", "a", "new", "# Fun", "c", "b"]);
  const twoWorks = { ...saved, order: ["# Job", "a", "# Work", "b", "c"] };
  expect(ordered(["# Work", "a", "b", "# Home", "c", "new"], { ...twoWorks, base })).toEqual([...twoWorks.order, "new"]);
  expect(ordered(["# Work", "a", "new", "b", "# Home", "c"], twoWorks)).toEqual(["# Job", "a", "new", "# Work", "b", "c"]);
  expect(ordered(["# Office", "a", "b", "# Home", "c"], twoWorks)).toEqual(["# Office", "a", "# Work", "b", "c"]);
  expect(ordered(base, { base: [1, ...base], order: ["a"] })).toEqual(base);
  expect(ordered([...base, "# Fun", "new"], saved)).toEqual(["# Job", "a", "# Fun", "b", "c", "new"]);
  expect(ordered(["# Office", "a", "b", "# Home", "c"], saved)).toEqual(["# Office", "a", "# Fun", "b", "c"]);
  expect(ordered(["a", "b", "c"], { base: ["a", "b", "c"], order: ["a", "# Fun", "b", "c"], renamed: null })).toEqual(["a", "# Fun", "b", "c"]);
  expect(renamedNow({ "# Job": "# Work", "# Fun": "# New group", "# Gone": "# Home" }, saved.order, base)).toEqual({ "# Job": "# Work" });
  expect(["  My   work ", "", "   ", "x".repeat(60)].map(headingFrom)).toEqual(["# My work", "", "", `# ${"x".repeat(40)}`]);
});

test("an arranged page keeps the owner's order, takes in what is new, and gives way to a new layout", () => {
  const saved = { base: ["a", "b", "c"], order: ["c", "a", "b"] };
  expect(ordered(["a", "b", "c"], saved)).toEqual(["c", "a", "b"]);
  expect(ordered(["a", "b", "c", "d"], saved)).toEqual(["c", "a", "b", "d"]);
  expect(ordered(["a", "x", "b", "c"], saved)).toEqual(["c", "a", "x", "b"]);
  expect(ordered(["x", "a", "b", "c"], saved)[0]).toBe("x");
  expect(ordered(["a", "c"], saved)).toEqual(["c", "a"]);
  expect(ordered(["b", "a", "c"], saved)).toEqual(["b", "a", "c"]);
  for (const broken of [undefined, null, 1, "x", {}, { base: ["a"], order: 3 }, { base: [], order: [] }]) expect(ordered(["a", "b"], broken)).toEqual(["a", "b"]);
  expect(ordered(["a", "b", "c"], { base: ["a", "b", "c"], order: ["c", "c", "gone"] })).toEqual(expect.arrayContaining(["a", "b", "c"]));
  expect(ordered(["a", "b", "x"], saved)).toEqual(["x", "a", "b"]);
  expect(moved(["a", "b", "c"], "a", 2)).toEqual(["b", "c", "a"]);
  expect(moved(["a", "b", "c"], "c", 0)).toEqual(["c", "a", "b"]);
});

test("groups are kept when the owner arranged them, and a new widget lands in the group it was made for", () => {
  const base = ["a", "# Work", "b", "c", "# Home", "d"];
  const saved = { base, order: ["a", "# Home", "d", "c", "# Work", "b"] };
  expect(ordered(base, saved)).toEqual(saved.order);
  expect(ordered([...base, "e"], saved)).toEqual(["a", "# Home", "d", "c", "e", "# Work", "b"]);
  expect(ordered([...base, "# Fun", "e"], saved)).toEqual([...saved.order, "# Fun", "e"]);
  expect(ordered(["a", "# Office", "b", "c", "# Home", "d"], saved)).toEqual(["a", "# Home", "d", "c", "# Office", "b"]);
  for (const regrouped of [["a", "b", "c", "d"], ["# Work", "a", "b", "c", "# Home", "d"], ["a", "# Work", "b", "# Fun", "c", "# Home", "d"]]) expect(ordered(regrouped, saved)).toEqual(regrouped);
  expect(ordered(["# Now", "a", "b", "# Later", "c"], { base: ["a", "b", "c"], order: ["c", "b", "a"] })).toEqual(["# Now", "a", "b", "# Later", "c"]);
  expect(movedGroup(base, "# Home", -1)).toEqual(["a", "# Home", "d", "# Work", "b", "c"]);
  expect(movedGroup(base, "# Work", -1)).toEqual(base);
  expect(movedGroup(base, "# Home", 1)).toEqual(base);
});
