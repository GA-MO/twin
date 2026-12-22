import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";

let a: Sandbox;
let b: Sandbox;
let remote = "";

const sync = (s: Sandbox) => s.twin(["machines"]);
const read = (s: Sandbox, rel: string) => readFileSync(join(s.repo, rel), "utf8");
const has = (s: Sandbox, rel: string) => existsSync(join(s.repo, rel));
const profile = (s: Sandbox) => JSON.parse(read(s, "profile/twin.json"));
const files = (s: Sandbox) => s.git(s.repo, "-c", "core.quotePath=false", "ls-tree", "-r", "--name-only", "refs/twin/backup").split("\n");
const head = (s: Sandbox) => s.git(s.repo, "rev-parse", "refs/twin/backup");
const today = new Date().toLocaleDateString("sv-SE");

function prompt(s: Sandbox, text: string) {
  const dir = join(s.home, ".claude/projects/-work");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "s.jsonl"), `${JSON.stringify({ type: "user", timestamp: new Date().toISOString(), cwd: realpathSync(s.repo), message: { role: "user", content: text } })}\n`);
}

function boot(prefix: string, name: string): Sandbox {
  const s = sandbox(prefix);
  s.git(s.repo, "init", "-q", "-b", "main");
  expect(s.twin(["setup", name, "--no-schedule", "--no-sync"]).code).toBe(0);
  return s;
}

beforeAll(() => {
  a = boot("twin-a-", "nok");
  b = boot("twin-b-", "temp");
  remote = join(a.work, "backup.git");
  Bun.spawnSync(["git", "init", "-q", "--bare", remote]);
  a.git(a.repo, "remote", "add", "backup", remote);
  a.twin(["profile", "onboarded=today", "radar=ui", "maxRuns=7"]);
  a.write("profile/mode/SKILL.md", "---\nname: nok-mode\n---\n\n# nok-mode\n\nowner of A\n");
  a.write("profile/rules.json", '{ "rules": [] }\n');
  a.write("notes/2026-12-01-ก่อน.md", "---\nkind: todo\nstatus: open\n---\n# ก่อน\n\none\n\ntwo\n\nthree\n");
  a.write("notes/2026-12-01-ก่อน/shot.png", "png");
  a.write("notes/2026-12-02-gone.md", "---\nkind: fact\n---\n# gone\n");
  a.write("profile/scripts/run.sh", "#!/bin/sh\n");
  a.write("journal/2026-12-01.md", "# 2026-12-01\n\nfrom A\n");
}, 120_000);

afterAll(() => {
  a.remove();
  b.remove();
});

test("a second computer cannot join a backup that is missing or empty, and nothing is left behind", () => {
  for (const url of [join(a.work, "nowhere.git"), remote]) {
    expect(b.twin(["machines", "join", url]).code).toBe(1);
    expect(b.git(b.repo, "remote")).toBe("");
  }
  for (const args of [["join"], ["join", "--main"], ["join", "x", "y"], ["leave"], ["--main"], ["join", "--upload-pack=x"]]) expect(b.twin(["machines", ...args]).code).toBe(1);
  expect(profile(b).name).toBe("temp");
}, 60_000);

test("joining brings the identity and notes over, and keeps this computer's own settings", () => {
  expect(sync(a).out).toContain("เครื่องหลัก");
  b.write("journal/2026-12-01.md", "# 2026-12-01\n\nfrom B\n");
  b.write("notes/2026-12-03-b.md", "---\nkind: fact\n---\n# b\n");
  b.write("profile/twin.json", JSON.stringify({ ...profile(b), maxRuns: 2 }));
  const joined = b.twin(["machines", "join", remote]);
  expect(joined.err).toBe("");
  expect(joined.code).toBe(0);
  expect(read(b, "profile/mode/SKILL.md")).toContain("owner of A");
  expect(profile(b)).toMatchObject({ name: "nok", radar: "ui", maxRuns: 2, sources: { claudeCode: false } });
  expect(profile(b).onboarded).toBe(profile(a).onboarded);
  expect(existsSync(join(b.home, ".claude/skills/nok-mode/SKILL.md"))).toBe(true);
  expect(existsSync(join(b.home, ".claude/skills/temp-mode"))).toBe(false);
  expect(has(b, "profile/conflicts")).toBe(false);
  expect(read(b, "journal/2026-12-01.md")).toContain("from A");
  expect(has(b, "notes/2026-12-01-ก่อน/shot.png")).toBe(false);
  expect(sync(a).code).toBe(0);
  expect(has(a, "notes/2026-12-03-b.md")).toBe(true);
  expect(readdirSync(join(a.repo, "journal")).some((f) => /^2026-12-01@.+\.md$/.test(f) && read(a, `journal/${f}`).includes("from B"))).toBe(true);
  expect(profile(a)).toMatchObject({ maxRuns: 7 });
  expect(files(a).filter((f) => f.endsWith("twin.json"))).toHaveLength(2);
  expect(files(a).some((f) => f.includes("machine.json"))).toBe(false);
}, 120_000);

test("with nothing new, both computers settle on one commit and make no more", () => {
  for (const s of [a, b, a, b]) expect(sync(s).code).toBe(0);
  const settled = head(a);
  expect(head(b)).toBe(settled);
  for (const s of [b, a, b]) expect(sync(s).out).toContain("ไม่มีอะไรเปลี่ยน");
  expect([head(a), head(b)]).toEqual([settled, settled]);
}, 120_000);

test("edits to different parts of one note merge, deletions travel, and pictures stay where they are", () => {
  const note = "notes/2026-12-01-ก่อน.md";
  a.write(note, read(a, note).replace("status: open", "status: done"));
  b.write(note, read(b, note).replace("three", "three from B"));
  rmSync(join(b.repo, "notes/2026-12-02-gone.md"));
  for (const s of [a, b, a]) expect(sync(s).code).toBe(0);
  for (const s of [a, b]) {
    expect(read(s, note)).toContain("status: done");
    expect(read(s, note)).toContain("three from B");
    expect(has(s, "notes/2026-12-02-gone.md")).toBe(false);
  }
  expect(has(a, "notes/2026-12-01-ก่อน/shot.png")).toBe(true);
}, 120_000);

test("the same line changed on both keeps both versions, tells the owner, and settling it on one computer settles the other", () => {
  a.write("profile/rules.json", '{ "rules": ["A"] }\n');
  b.write("profile/rules.json", '{ "rules": ["B"] }\n');
  expect(sync(a).code).toBe(0);
  expect(sync(b).out).toContain("แก้ชนกัน 1 ไฟล์");
  expect(sync(a).code).toBe(0);
  for (const s of [a, b]) {
    expect(JSON.parse(read(s, "profile/rules.json"))).toEqual({ rules: ["A"] });
    const [copy = ""] = readdirSync(join(s.repo, "profile/conflicts/profile"));
    expect(read(s, `profile/conflicts/profile/${copy}`)).toContain("B");
    expect(s.twin(["brief"]).out).toContain("แก้ไฟล์เดียวกันจาก 2 เครื่อง 1 ไฟล์");
  }
  rmSync(join(a.repo, "profile/conflicts"), { recursive: true });
  for (const s of [a, b]) expect(sync(s).code).toBe(0);
  expect(has(b, "profile/conflicts")).toBe(false);
}, 120_000);

test("a note edited on one computer survives being deleted on the other", () => {
  rmSync(join(a.repo, "notes/2026-12-03-b.md"));
  b.write("notes/2026-12-03-b.md", "---\nkind: fact\n---\n# b, still in use\n");
  for (const s of [a, b, a]) expect(sync(s).code).toBe(0);
  for (const s of [a, b]) expect(read(s, "notes/2026-12-03-b.md")).toContain("still in use");
}, 120_000);

test("each computer writes its own journal of the day, and both can read both", () => {
  for (const [s, text] of [[a, "asked on A"], [b, "asked on B"]] as const) {
    prompt(s, text);
    s.twin(["consent", "claudeCode", "on"]);
    expect(s.twin(["sync", "journal"]).out).toContain("journal: ok");
  }
  for (const s of [a, b, a]) expect(sync(s).code).toBe(0);
  for (const s of [a, b]) expect(s.twin(["sync", "journal"]).out).toContain("journal: ok");
  for (const s of [a, b]) {
    const days = readdirSync(join(s.repo, "journal")).filter((f) => f.startsWith(today)).sort();
    expect(days).toHaveLength(2);
    expect(read(s, `journal/${today}.md`)).toContain("asked on A");
    expect(read(s, `journal/${days.find((f) => f.includes("@"))}`)).toContain("asked on B");
  }
}, 120_000);

test("offline work is kept and goes out later", () => {
  b.git(b.repo, "remote", "set-url", "backup", join(b.work, "offline.git"));
  b.write("notes/2026-12-04-offline.md", "---\nkind: fact\n---\n# offline\n");
  const off = sync(b);
  expect(off.code).toBe(1);
  expect(off.out).toContain("บันทึก snapshot ใหม่");
  a.write("notes/2026-12-04-a.md", "---\nkind: fact\n---\n# a\n");
  expect(sync(a).code).toBe(0);
  b.git(b.repo, "remote", "set-url", "backup", remote);
  for (const s of [b, a]) expect(sync(s).code).toBe(0);
  for (const s of [a, b]) for (const f of ["offline", "a"]) expect(has(s, `notes/2026-12-04-${f}.md`)).toBe(true);
}, 120_000);

test("a replacement computer takes the main one's place", () => {
  const c = boot("twin-c-", "fresh");
  try {
    a.write("state/audit/ledger.jsonl", "");
    expect(sync(a).code).toBe(0);
    const joined = c.twin(["machines", "join", remote, "--main"]);
    expect(joined.err).toBe("");
    expect(sync(c).out).toContain("เครื่องหลัก");
    expect(has(c, "state/audit/ledger.jsonl")).toBe(true);
    expect(files(c).filter((f) => f.endsWith("twin.json"))).toHaveLength(2);
    expect(dirname(files(c).find((f) => f.startsWith("machines/")) ?? "")).toMatch(/^machines\/.+\/profile$/);
  } finally {
    c.remove();
  }
}, 120_000);
