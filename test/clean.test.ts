import { expect, test } from "bun:test";
import { existsSync, mkdirSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { staleChromeClones } from "../lib/clean.ts";
import { sandbox } from "./harness.ts";

const at = (s: string) => Date.parse(s);
const now = at("2026-12-23T08:30:00");
const old = { path: "old", createdAt: at("2026-12-03T19:24:57") };
const main = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

test("a copy no open Chrome started with is stale", () => {
  expect(staleChromeClones([old], "Mon Dec 21 09:00:00 2026     /sbin/launchd\n", now)).toEqual(["old"]);
});

test("the copy of each open Chrome is kept, whatever its flags", () => {
  const user = { path: "user", createdAt: at("2026-12-20T10:09:14") };
  const baton = { path: "baton", createdAt: at("2026-12-20T18:12:52") };
  const ps = [`Sun Dec 20 10:09:14 2026     ${main}`, `Sun Dec 20 18:12:51 2026     ${main} --user-data-dir=/x --remote-debugging-port=9333`].join("\n");
  expect(staleChromeClones([user, old, baton], ps, now)).toEqual(["old"]);
});

test("a copy younger than a day is kept", () => {
  expect(staleChromeClones([{ path: "new", createdAt: at("2026-12-23T07:00:00") }], "Mon Dec 21 09:00:00 2026     /sbin/launchd\n", now)).toEqual([]);
});

test("nothing is stale when the process list is empty or a Chrome start time is unreadable", () => {
  expect(staleChromeClones([old], "", now)).toEqual([]);
  expect(staleChromeClones([old], `อา. 20 ธ.ค. 10:09:14 2569     ${main}`, now)).toEqual([]);
});

test.if(process.platform === "darwin")("clean removes a stale Chrome copy from the user's temp folder and --dry only names it", () => {
  const s = sandbox("twin-clean-");
  try {
    const dir = join(s.home, "X/com.google.Chrome.code_sign_clone");
    const stale = join(dir, "code_sign_clone.old");
    const fresh = join(dir, "code_sign_clone.new");
    s.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded: null }));
    mkdirSync(join(s.home, "T"));
    for (const d of [stale, fresh]) mkdirSync(d, { recursive: true });
    utimesSync(stale, new Date("2020-01-01"), new Date("2020-01-01"));
    expect(s.twin(["clean", "--dry"]).out).toContain("สำเนา Chrome ที่ไม่ได้ใช้แล้ว 1 ชุด");
    expect(s.twin(["clean", "--dry"], "", { TWIN_LANG: "en" }).out).toBe("would free 0.0G from 1 item\n- 1 unused copy of Chrome\n");
    expect(existsSync(stale)).toBe(true);
    s.twin(["clean"]);
    expect(existsSync(stale)).toBe(false);
    expect(existsSync(fresh)).toBe(true);
  } finally {
    s.remove();
  }
});
