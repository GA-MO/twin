import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";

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

test("one source fails while the other goes on, the last good value stays with since when it failed, and a slow one is stopped by its own limit", () => {
  const flag = join(s.work, "gold-is-down");
  page("home", `title: "Home", sources: {
    gold: { everyMinutes: 60, run: async () => { if (existsSync(${JSON.stringify(flag)})) throw new Error("the shop is closed"); return { price: 71250 }; } },
    rain: { everyMinutes: 30, run: async () => ({ temperature: 27 }) },
    slow: { everyMinutes: 30, timeoutSeconds: 1, run: () => new Promise(() => setInterval(() => {}, 1000)) },
  }`);
  ok(s.twin(["sync"]));
  expect(kept("home.gold")).toMatchObject({ status: "ok", data: { price: 71250 } });
  expect(kept("home.slow")).toMatchObject({ status: "error", why: "ใช้เวลาเกิน 1 วินาที" });
  s.write("../gold-is-down", "");
  ok(s.twin(["sync", "home.gold"]));
  ok(s.twin(["sync", "home.rain"]));
  const first = kept("home.gold");
  expect(first).toMatchObject({ status: "error", why: "the shop is closed", data: { price: 71250 } });
  ok(s.twin(["sync", "home.gold"]));
  expect(kept("home.gold").failedAt).toBe(first.failedAt);
  expect(kept("home.rain")).toMatchObject({ status: "ok", data: { temperature: 27 } });
}, 60_000);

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
  expect(state().paused.bad).toBeUndefined();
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
  rmSync(join(s.repo, "profile/pages/ping"), { recursive: true });
  rmSync(join(s.repo, "profile/pages/pong"), { recursive: true });
}, 60_000);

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
}, 30_000);
