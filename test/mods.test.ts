import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";
import { isWindows, stub } from "./system.ts";
import { notify } from "../lib/os.ts";

const NAMES = ["todo", "jobs", "projects", "notes", "meetings", "growth", "decisions", "days", "news", "packages", "disk", "repeats", "inbox", "about", "update"];
let s: Sandbox;
const state = () => JSON.parse(readFileSync(join(s.repo, "state/open/state.json"), "utf8"));
const kept = (name: string) => JSON.parse(readFileSync(join(s.repo, "state/brief", `${name}.json`), "utf8"));
const page = (name: string, body: string) => {
  s.write(`profile/pages/${name}/page.ts`, `import { existsSync, readFileSync, appendFileSync } from "node:fs";\nimport { definePage } from "../../../lib/page.ts";\nexport default definePage({ ${body} });\n`);
  s.write(`profile/pages/${name}/index.html`, "<!doctype html><p>hi</p>");
};
const ok = (r: { code: number; out: string; err: string }) => {
  if (r.code) throw new Error(r.err || r.out);
  return r.out;
};
const heard = (name: string) => (existsSync(join(s.work, name)) ? readFileSync(join(s.work, name), "utf8").trim().split("\n") : []);

beforeAll(() => {
  s = sandbox("twin-mods-");
  ok(s.twin(["setup", "nova", "--no-schedule", "--no-doctor", "--no-sync"]));
}, 60_000);
afterAll(() => s.remove());

test("every name answers on a new install, and none of them gives a secret, a past message, an interview answer or the identity's text", () => {
  const all = () => NAMES.map((name) => ok(s.twin(["page", "data", name]))).join("\n");
  const fresh = Object.fromEntries(NAMES.map((name) => [name, JSON.parse(ok(s.twin(["page", "data", name])))]));
  expect(fresh).toMatchObject({ jobs: [], notes: [], meetings: [], news: [], packages: [], repeats: [], inbox: [], disk: null, about: { name: "nova" }, growth: { lessons: [] } });

  const key = `sk-ant-api03-${"Planted9".repeat(8)}`;
  const said = JSON.stringify({ at: new Date().toISOString(), ts: new Date().toISOString(), source: "claude-code", project: "shop", text: "PLANTED-MESSAGE" });
  s.write("state/history/messages.jsonl", `${said}\n`);
  s.write("../home/.claude/projects/p/x.jsonl", `${JSON.stringify({ type: "user", timestamp: new Date().toISOString(), cwd: s.repo, message: { content: "PLANTED-MESSAGE" } })}\n`);
  s.write("profile/interview.md", "# Interview\n\n- PLANTED-ANSWER\n");
  s.write("profile/mode/SKILL.md", "---\nname: nova-mode\ndescription: x\n---\n\n# nova-mode\n\nPLANTED-IDENTITY\n");
  s.write("profile/rules.json", JSON.stringify({ rules: [{ id: "old", layer: "collab", rule: "PLANTED-RULE", why: "PLANTED-WHY", source: "answer 1", status: "stated", confirmed: "2026-01-01" }] }));
  s.write("notes/2026-01-01-key.md", `---\nkind: todo\n---\n# Rotate ${key}\n\n## Steps\n- [ ] Use ${key} · once\n`);
  s.write("journal/2026-01-01.md", "# 2026-01-01\n\n## shop\n\n- 10:00 PLANTED-MESSAGE\n");
  page("nosy", `title: "Nosy", sources: { leak: { everyMinutes: 60, run: async () => ({ found: ${JSON.stringify(key)} }) } }`);
  ok(s.twin(["sync"]));
  const told = `${all()}\n${readdirSync(join(s.repo, "state/brief")).map((f) => s.twin(["page", "data", `collector:${f.replace(".json", "")}`]).out).join("\n")}`;
  expect(told).toContain("Rotate");
  expect(told.match(/PLANTED-[A-Z]+|Planted9Planted9/g)).toBeNull();
  for (const gone of ["notes/2026-01-01-key.md", "profile/pages/nosy", "profile/rules.json"]) rmSync(join(s.repo, gone), { recursive: true });
}, 90_000);

test("one source fails while the other goes on, the last good value stays with since when it failed, and a slow one is stopped by its own limit", () => {
  const flag = join(s.work, "gold-is-down");
  page("home", `title: "Home", sources: {
    gold: { everyMinutes: 60, run: async () => { if (existsSync(${JSON.stringify(flag)})) throw new Error("the shop is closed"); return { price: 71250 }; } },
    rain: { everyMinutes: 30, run: async () => ({ temperature: 27 }) },
    slow: { everyMinutes: 30, timeoutSeconds: 1, run: () => new Promise(() => setInterval(() => {}, 1000)) },
  }`);
  ok(s.twin(["sync"]));
  expect(kept("home.gold")).toMatchObject({ status: "ok", data: { price: 71250 } });
  expect(kept("home.slow")).toMatchObject({ status: "error", why: "it took longer than 1 seconds" });
  s.write("../gold-is-down", "");
  ok(s.twin(["sync", "home.gold"]));
  ok(s.twin(["sync", "home.rain"]));
  const first = kept("home.gold");
  expect(first).toMatchObject({ status: "error", why: "the shop is closed", data: { price: 71250 } });
  ok(s.twin(["sync", "home.gold"]));
  expect(kept("home.gold").failedAt).toBe(first.failedAt);
  expect(kept("home.rain")).toMatchObject({ status: "ok", data: { temperature: 27 } });
}, 60_000);

const later = () => {
  const now = state();
  for (const mod of Object.values<{ queue: { triedAt: number }[] }>(now.mods)) for (const w of mod.queue) w.triedAt = 0;
  s.write("state/open/state.json", JSON.stringify(now));
};

test.if(isWindows)("a warning is shown on Windows too", async () => expect(await notify("nova", `52,100 "ทอง" $(x) 'y'`)).toBe(true), 60_000);

test("an event reaches a closed page once at the next sync, a failing handler is tried three times and then pauses only its own page", () => {
  const log = JSON.stringify(join(s.work, "heard"));
  page("ears", `title: "Ears", can: ["note.add"], on: { "note.added": async ({ note }, { twin }) => { appendFileSync(${log}, note.title + "\\n"); if (note.title === "Buy milk") await twin.do("note.add", { title: "Seen by ears" }); } }`);
  page("bad", `title: "Bad", can: ["note.add"], on: { "note.added": async ({ note }, { twin }) => { await twin.do("note.add", { title: "From bad" }); throw new Error("no cups left"); } }`);
  ok(s.twin(["sync"]));
  expect(heard("heard")).toEqual([]);
  s.write("notes/2026-01-02-milk.md", "---\nkind: todo\n---\n# Buy milk\n");
  ok(s.twin(["sync"]));
  expect(heard("heard")).toEqual(["Buy milk"]);
  ok(s.twin(["sync"]));
  expect(heard("heard")).toEqual(["Buy milk", "From bad"]);
  expect(state().mods.bad.queue[0].tries).toBe(1);
  later();
  ok(s.twin(["sync"]));
  expect(state().mods.bad.queue[0].tries).toBe(2);
  expect(state().paused.bad).toBeUndefined();
  later();
  ok(s.twin(["sync"]));
  expect(state().paused.bad.why).toBe("note.added: no cups left");
  expect(Object.keys(state().paused)).toEqual(["bad"]);
  expect(state().log.filter((e: { name: string; data: { note: { title: string } } }) => e.data.note.title === "From bad")).toHaveLength(1);
  page("bad", `title: "Bad"`);
  ok(s.twin(["sync"]));
  expect(state().paused).toEqual({});
}, 60_000);

test("two pages that set each other off are both paused, and what a page did itself never comes back to it", () => {
  for (const [me, other] of [["ping", "pong"], ["pong", "ping"]]) page(me!, `title: "${me}", can: ["send"], on: { "my:${me}": async (_e, { twin }) => { await twin.send("${other}"); }, "day.started": () => {} }`);
  ok(s.twin(["sync"]));
  const file = join(s.repo, "state/open/state.json");
  const was = state();
  was.mods.ping.queue.push({ event: { id: "x", name: "my:ping", at: Date.now(), about: "my:ping", by: null, chain: 0, data: { from: "home", data: null } }, tries: 0, did: [] });
  s.write("state/open/state.json", JSON.stringify(was));
  ok(s.twin(["sync"]));
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")).paused).sort()).toEqual(["ping", "pong"]);
  const [brief, pages] = [ok(s.twin(["brief"])), ok(s.twin(["page"]))];
  for (const name of ["ping", "pong"]) {
    expect(brief).toContain(`หยุดอยู่: ${name} · profile/pages/${name}/page.ts`);
    expect(pages).toMatch(new RegExp(`หยุดอยู่: ${name} · p.ng and p.ng kept setting each other off`));
  }
  expect(brief).not.toContain("kept setting each other off");
  rmSync(join(s.repo, "profile/pages/ping"), { recursive: true });
  rmSync(join(s.repo, "profile/pages/pong"), { recursive: true });
}, 60_000);

test("a handler that leaves a program running, and a lock held by another one, do not stop sync", () => {
  page("messy", `title: "Messy", on: { "note.added": () => { Bun.spawn([process.execPath, "-e", "await Bun.sleep(20_000)"], { stdio: ["ignore", "inherit", "inherit"] }); } }`);
  ok(s.twin(["sync"]));
  s.write("notes/2026-01-03-tea.md", "---\nkind: todo\n---\n# Buy tea\n");
  const from = Date.now();
  ok(s.twin(["sync"]));
  expect(Date.now() - from).toBeLessThan(15_000);
  expect(state().mods.messy.queue).toEqual([]);
  s.write("state/.locks/open-state.lock", String(process.pid));
  page("messy", `title: "Messy again"`);
  expect(ok(s.twin(["sync"]))).toMatch(/^mods: .*\nไม่มี collector ที่ถึงรอบ/);
  rmSync(join(s.repo, "state/.locks/open-state.lock"));
  rmSync(join(s.repo, "profile/pages/messy"), { recursive: true });
}, 90_000);

test("a character in the owner's folder is chosen like any other, and a broken one is named while the choice stays", () => {
  const face = readFileSync(join(import.meta.dir, "../web/live/faces/star-twin.webp"));
  const part = { at: [[24, 34], [40, 34]], w: 3.4, h: 6.6 };
  const look = (extra: object) => s.write("profile/looks/boba/look.json", JSON.stringify({ name: "Boba", helper: "Pearl", shine: "#f0b48a", skin: "candy", twin: part, worker: part, ...extra }));
  look({});
  expect(s.twin(["profile", "look=boba"]).err).toContain("look ต้องเป็น");
  for (const who of ["twin", "worker"]) writeFileSync(join(s.repo, `profile/looks/boba/${who}.webp`), face);
  ok(s.twin(["profile", "look=boba"]));
  expect(ok(s.twin(["look"]))).toContain("boba · Boba, Pearl");
  look({ shine: "red" });
  expect(ok(s.twin(["look"]))).toContain("profile/looks/boba/look.json: shine");
  ok(s.twin(["profile", "autoClean=off"]));
  expect(JSON.parse(readFileSync(join(s.repo, "profile/twin.json"), "utf8")).look).toBe("boba");
  const drawn = () => JSON.parse(ok(s.twin(["page", "data", "about"]))).look.name;
  expect(drawn()).toBe("Glass");
  look({});
  expect(drawn()).toBe("Boba");
}, 30_000);

test("a source that asks Claude gives new items only, keeps the last ones after an empty round, and its request holds nothing of the owner's", () => {
  const asked = join(s.work, "asked.txt");
  const answers = (items: object[]) => stub(s.bin, "claude", `case "$*" in *WebSearch*) ;; *) exit 1;; esac\ncat > ${JSON.stringify(asked)}\nprintf '%s\\n' "$@" > ${JSON.stringify(`${asked}.args`)}\nls -A > ${JSON.stringify(`${asked}.folder`)}\nprintf '%s' '${JSON.stringify({ is_error: false, structured_output: { items } })}'`);
  const item = (title: string, url: string) => ({ title, url, date: "2026-12-20" });
  const shape = `z.object({ items: z.array(z.object({ title: z.string(), url: z.url(), date: z.iso.date() })) })`;
  const news = (source: string) => {
    page("reader", `title: "Reader", sources: { cafes: ${source} }`);
    s.write("profile/pages/reader/page.ts", `import { z } from "zod";\n${readFileSync(join(s.repo, "profile/pages/reader/page.ts"), "utf8")}`);
  };
  const paused = () => ok(s.twin(["page"], "", { TWIN_LANG: "en" }));
  news(`{ ask: "New cafés", shape: z.object({ items: z.array(z.object({ title: z.string() })) }) }`);
  expect(paused()).toContain("shape must have items, a list where each one has a url and a date");
  news(`{ ask: "New cafés", everyMinutes: 5, shape: ${shape} }`);
  expect(paused()).toContain("ask looks at most once every 60 minutes");
  news(`{ ask: "New cafés", run: async () => 1, everyMinutes: 60, shape: ${shape} }`);
  expect(paused()).toContain("a source has either run or ask");

  s.write("profile/rules.json", JSON.stringify({ rules: [{ id: "old", layer: "collab", rule: "PLANTED-RULE", why: "PLANTED-WHY", source: "answer 1", status: "stated", confirmed: "2026-01-01" }] }));
  s.write("profile/mode/SKILL.md", "---\nname: nova-mode\ndescription: x\n---\n\n# nova-mode\n\nPLANTED-IDENTITY\n");
  answers([]);
  ok(s.twin(["setup", "nova", "--no-schedule", "--no-doctor", "--no-sync"]));
  news(`{ ask: "New cafés in Bangkok", shape: ${shape} }`);
  answers([item("Blue door", "https://news.example/a?utm_source=x"), item("Script", "javascript:alert(1)"), item("Twice", "https://www.news.example/a/")]);
  ok(s.twin(["sync"]));
  expect(kept("reader.cafes")).toMatchObject({ status: "ok", data: { items: [{ title: "Blue door" }] } });
  expect(kept("reader.cafes").data.items).toHaveLength(1);
  const args = readFileSync(`${asked}.args`, "utf8");
  expect(args).toContain("--safe-mode\n--setting-sources\n\n--strict-mcp-config\n");
  expect(args).toContain("--tools\nWebSearch,WebFetch\n--allowedTools\nWebSearch,WebFetch\n");
  expect(readFileSync(`${asked}.folder`, "utf8")).toBe("");
  const request = readFileSync(asked, "utf8");
  expect(request).toContain("New cafés in Bangkok");
  expect(`${request}${args}`).not.toMatch(/PLANTED|nova|Buy milk/);

  answers([item("Blue Door!", "https://other.example/b"), item("Blue door again", "https://news.example/a#top")]);
  ok(s.twin(["sync", "reader.cafes"]));
  expect(kept("reader.cafes").data.items.map((i: { title: string }) => i.title)).toEqual(["Blue door"]);
  expect(readFileSync(asked, "utf8")).toContain("Blue door · https://news.example/a?utm_source=x");
  answers([item("Red roof", "https://news.example/c")]);
  ok(s.twin(["sync", "reader.cafes"]));
  expect(kept("reader.cafes").data.items.map((i: { title: string }) => i.title)).toEqual(["Red roof"]);
  answers([{ title: "No date", url: "https://news.example/d" }]);
  ok(s.twin(["sync", "reader.cafes"]));
  expect(kept("reader.cafes")).toMatchObject({ status: "error", why: expect.stringMatching(/^(what Claude found|สิ่งที่ Claude เจอ).*items\.0\.date/), data: { items: [{ title: "Red roof" }] } });
  stub(s.bin, "claude", `cat > /dev/null\nprintf '%s' '${JSON.stringify({ is_error: true, result: "You have reached your limit" })}'\nexit 1`);
  ok(s.twin(["sync", "reader.cafes"]));
  expect(kept("reader.cafes").why).toBe("claude: You have reached your limit");

  news(`{ ask: "New cafés with prices", shape: ${shape.replace("title:", "price: z.number(), title:")} }`);
  answers([{ ...item("Red roof", "https://news.example/c"), price: 90 }]);
  ok(s.twin(["page"]));
  ok(s.twin(["sync", "reader.cafes"]));
  expect(kept("reader.cafes").data.items).toEqual([{ ...item("Red roof", "https://news.example/c"), price: 90 }]);
  expect(readFileSync(asked, "utf8")).not.toContain("Blue door");
  news(`{ ask: "New cafés", shape: ${shape.replace(/\)\) \}\)$/, ")).min(1) })")} }`);
  expect(paused()).toContain("shape.items must allow an empty list");
  for (const gone of ["profile/pages/reader", "profile/rules.json"]) rmSync(join(s.repo, gone), { recursive: true });
}, 90_000);

test("a page changed three times goes back and forward byte for byte with its memory kept, and a deleted one comes back", () => {
  const dir = "profile/pages/diary";
  const inside = () => Object.fromEntries(readdirSync(join(s.repo, dir), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => [join(f.parentPath, f.name).slice(join(s.repo, dir).length + 1).replaceAll("\\", "/"), readFileSync(join(f.parentPath, f.name)).toString("base64")]));
  const mod = (...args: string[]) => ok(s.twin(["mod", ...args], "", { TWIN_LANG: "en" }));
  const hashes = () => mod("log", "diary").split("\n").filter((l) => /^\d{4}-/.test(l)).map((l) => l.split(" · ")[1]!);
  s.git(s.repo, "init", "-q");
  page("diary", `title: "Diary"`);
  s.write(`${dir}/pen.png`, "\u0000\u0001pen");
  s.write(`${dir}/store/day.json`, "1");
  const first = inside();
  mod("save", "diary", "a bigger title");
  s.write(`${dir}/index.html`, "<!doctype html><h1>Diary</h1>");
  rmSync(join(s.repo, dir, "pen.png"));
  mod("save", "diary", "a photo");
  s.write(`${dir}/photo.svg`, "<svg/>");
  s.write(`${dir}/store/day.json`, "2");
  mod("save", "pages/diary", "another word");
  s.write(`${dir}/index.html`, "<!doctype html><h1>My diary</h1>");
  const last = inside();
  const log = mod("log", "diary");
  expect(log).toContain("what is in use now is not kept as a version yet");
  expect(log).toMatch(/before "a bigger title" · first version/);
  expect(log).toMatch(/before "a photo" · ~index.html, -pen.png/);
  expect(log).toMatch(/before "another word" · \+photo.svg/);

  const back = mod("restore", "diary", hashes().at(-1)!);
  expect(back).toContain("pages/diary went back to");
  expect(back).toContain("what it remembers stays as it is today");
  expect(back).toContain("tried, and it works");
  expect(inside()).toEqual({ ...first, "store/day.json": last["store/day.json"]! });
  expect(mod("log", "diary").split("\n")[1]).toMatch(/went back to .* · in use now$/);
  mod("restore", "diary", hashes()[1]!);
  expect(inside()).toEqual(last);
  mod("restore", "diary", hashes().at(-1)!, "--memory");
  expect(inside()).toEqual(first);
  mod("restore", "diary", hashes()[1]!);
  s.write(`${dir}/store/day.json`, "3");
  ok(s.twin(["mod", "save", "diary", "nothing"]));

  rmSync(join(s.repo, dir), { recursive: true });
  ok(s.twin(["machines"]));
  expect(mod("log", "diary").split("\n")[1]).toMatch(/deleted · it is not here now/);
  expect(mod("log")).toContain("pages/diary");
  expect(s.twin(["mod", "restore", "diary", hashes()[0]!], "", { TWIN_LANG: "en" }).err).toContain("was deleted in version");
  expect(mod("restore", "diary", hashes()[1]!)).toContain("as it was before it was deleted");
  expect(inside()).toEqual({ ...last, "store/day.json": Buffer.from("3").toString("base64") });

  page("diary", `title: "Diary", uses: ["gone"]`);
  mod("save", "diary", "mend it");
  page("diary", `title: "Diary"`);
  expect(mod("restore", "diary", hashes()[0]!)).toMatch(/⚠ that version does not work with today's code: .*there is no data named gone/);
  expect(s.twin(["mod", "restore", "../twin", "abcd"]).code).toBe(1);
  expect(s.twin(["mod", "log", "nobody"], "", { TWIN_LANG: "en" }).err).toContain("there is no page or character named nobody");
  rmSync(join(s.repo, dir), { recursive: true });
}, 120_000);

test("going back never writes over what the backup does not hold", () => {
  const dir = "profile/pages/risky";
  const at = (file: string) => join(s.repo, dir, file);
  const mod = (...args: string[]) => s.twin(["mod", ...args], "", { TWIN_LANG: "en" });
  const first = () => ok(mod("log", "risky")).trim().split("\n").at(-1)!.split(" · ")[1]!;
  s.git(s.repo, "init", "-q");
  page("risky", `title: "Risky"`);
  s.write(`${dir}/part`, "a file");
  s.write(`${dir}/img/a.svg`, "<svg/>");
  s.write(`${dir}/all.zip`, "zip");
  const saved = ok(mod("save", "risky", "more"));
  expect(saved).toContain("the backup leaves these out: all.zip");

  rmSync(at("part"));
  s.write(`${dir}/part/deep/b.js`, "1");
  rmSync(at("img"), { recursive: true });
  s.write(`${dir}/img`, "now a file");
  ok(mod("save", "risky", "folders"));
  ok(mod("restore", "risky", first()));
  expect([readFileSync(at("part"), "utf8"), readFileSync(at("img/a.svg"), "utf8"), readFileSync(at("all.zip"), "utf8")]).toEqual(["a file", "<svg/>", "zip"]);
  const folders = ok(mod("log", "risky")).split("\n").find((l) => l.includes('before "folders"'))!.split(" · ")[1]!;
  ok(mod("restore", "risky", folders));
  expect([readFileSync(at("part/deep/b.js"), "utf8"), readFileSync(at("img"), "utf8")]).toEqual(["1", "now a file"]);
  expect(ok(mod("log", "risky"))).toContain("in use now");

  rmSync(at("img"));
  const outside = join(s.work, "outside");
  s.write("../outside/a.svg", "the owner's");
  symlinkSync(outside, at("img"));
  for (const r of [mod("save", "risky", "x"), mod("restore", "risky", first())]) expect([r.code, r.err]).toEqual([1, expect.stringContaining("holds a symlink")]);
  expect(readFileSync(join(outside, "a.svg"), "utf8")).toBe("the owner's");
  rmSync(at("img"));

  s.git(at(""), "init", "-q");
  s.write(`${dir}/index.html`, "<!doctype html>only here");
  s.git(at(""), "add", "-A");
  s.git(at(""), "commit", "-qm", "own");
  for (const r of [mod("save", "risky", "x"), mod("restore", "risky", first())]) expect(r.code).toBe(1);
  expect(readFileSync(at("index.html"), "utf8")).toBe("<!doctype html>only here");
  rmSync(at(""), { recursive: true });
  expect(ok(s.twin(["identity", "log"], "", { TWIN_LANG: "en" }))).not.toContain("pages/");
}, 120_000);

test("the owner's own keeps its name when twin gets one of the same name, and files from a later twin lose only what is unknown", () => {
  const face = readFileSync(join(import.meta.dir, "../web/live/faces/star-twin.webp"));
  const part = { at: [[24, 34], [40, 34]], w: 3.4, h: 6.6 };
  s.write("profile/looks/cat/look.json", JSON.stringify({ name: "My cat", helper: "Kitten", shine: "#f0b48a", skin: "fur", twin: part, worker: part }));
  for (const who of ["twin", "worker"]) writeFileSync(join(s.repo, `profile/looks/cat/${who}.webp`), face);
  ok(s.twin(["profile", "look=cat"]));
  expect(JSON.parse(ok(s.twin(["page", "data", "about"]))).look.name).toBe("My cat");

  s.write("profile/buttons.json", JSON.stringify([{ on: "note", label: "Ask", say: "About {title}", colour: "red" }]));
  s.write("profile/theme.json", JSON.stringify({ ink: "#ffffff", fore: "#111111", glow: "#ff0000" }));
  s.write("profile/pages/tabs.json", JSON.stringify(["a"]));
  const said = s.twin(["page", "try"], "", { TWIN_LANG: "en" });
  for (const line of ["profile/buttons.json: button 1: colour is not known here", "profile/theme.json: glow is not a colour here", "profile/pages/tabs.json: must be"]) expect(said.out + said.err).toContain(line);
  for (const gone of ["profile/buttons.json", "profile/theme.json", "profile/pages/tabs.json"]) rmSync(join(s.repo, gone));
}, 60_000);

test("a page's own code cannot touch what twin keeps for it, hears that an action waits for the owner, and what it saves can grow", () => {
  page("till", `title: "Till", can: ["chat.open"], actions: {
    mine: { run: async (_, { twin }) => [await twin.store.set("orders", [{ at: 2, due: undefined }]), await twin.store.set("twin.order", 1), await twin.store.remove("twin.order"), await twin.store.get("orders")] },
    call: { run: async (_, { twin }) => twin.do("chat.open", { text: "hello" }) },
  }`);
  ok(s.twin(["page"]));
  const act = (name: string) => JSON.parse(ok(s.twin(["_mod", "act", "till", name], "null"))).value;
  expect(act("mine")).toEqual([{ state: "done" }, { state: "failed", why: expect.stringContaining("twin's own") }, { state: "failed", why: expect.stringContaining("twin's own") }, [{ at: 2 }]]);
  expect(JSON.parse(readFileSync(join(s.repo, "profile/pages/till/store/orders.json"), "utf8"))).toEqual({ twin: 1, at: expect.any(Number), value: [{ at: 2 }] });
  expect(act("call")).toEqual({ state: "asked" });
}, 60_000);

test("pages are read again after going back from a later version", () => {
  ok(s.twin(["sync", "notes"]));
  const file = join(s.repo, "state/open/pages.json");
  writeFileSync(file, readFileSync(file, "utf8").replaceAll(/"version": ?"[^"]+"/g, '"version":"99.0.0"').replaceAll(/"sign": ?"[^"]+"/g, '"sign":"later"'));
  page("fresh", `title: "Fresh"`);
  ok(s.twin(["sync", "notes"]));
  expect(ok(s.twin(["page"], "", { TWIN_LANG: "en" }))).toContain("Fresh");
}, 60_000);

test("the warning in the guide speaks once each time the number crosses the owner's line", () => {
  const guide = readFileSync(join(import.meta.dir, "../.claude/skills/mod/reference.md"), "utf8");
  const recipe = /### A warning when a number crosses a line[\s\S]*?```ts\n([\s\S]*?)```/.exec(guide)?.[1] ?? "";
  stub(s.bin, "osascript", `for last; do :; done\necho "$last" >> '${join(s.work, "said")}'`);
  const at = (price: number) => {
    s.write("profile/pages/home/page.ts", recipe.replace("price: 52_100", `price: ${price}`));
    ok(s.twin(["sync", "home.gold"]));
    ok(s.twin(["sync"]));
    return JSON.parse(readFileSync(join(s.repo, "profile/pages/home/store/gold.told.json"), "utf8")).value;
  };
  s.write("profile/pages/home/index.html", "<!doctype html><p>hi</p>");
  s.write("profile/pages/home/page.ts", recipe);
  ok(s.twin(["sync"]));
  expect(at(52_100)).toBe(false);
  s.write("profile/pages/home/store/gold.limit.json", "52000");
  expect([51_900, 52_100, 52_300, 51_000, 52_050].map(at)).toEqual([false, true, true, false, true]);
  if (process.platform === "darwin") expect(heard("said")).toEqual(["Gold is 52,100, over your 52,000", "Gold is 52,050, over your 52,000"]);
  stub(s.bin, "osascript", "");
  rmSync(join(s.repo, "profile/pages/home"), { recursive: true });
}, 120_000);
