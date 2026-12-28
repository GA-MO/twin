import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { notify } from "../lib/os.ts";
import { sandbox, type Sandbox } from "./harness.ts";
import { isWindows } from "./system.ts";

let s: Sandbox;
const state = () => JSON.parse(readFileSync(join(s.repo, "state/open/state.json"), "utf8"));
const page = (name: string, body: string) => {
  s.write(`profile/pages/${name}/page.ts`, `import { existsSync, readFileSync, appendFileSync } from "node:fs";\nimport { definePage } from "../../../lib/page.ts";\nexport default definePage({ ${body} });\n`);
  s.write(`profile/pages/${name}/index.html`, "<!doctype html><p>hi</p>");
};
const ok = (r: { code: number; out: string; err: string }) => {
  if (r.code) throw new Error(r.err || r.out);
  return r.out;
};

beforeAll(() => {
  s = sandbox("twin-mods-");
  ok(s.twin(["setup", "nova", "--no-schedule", "--no-doctor", "--no-sync"]));
}, 60_000);
afterAll(() => s.remove());

test.if(isWindows)("a warning is shown on Windows too", async () => expect(await notify("nova", `52,100 "ทอง" $(x) 'y'`)).toBe(true), 60_000);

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
