import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";
import { canLinkFiles, isWindows, REAL_GIT, SLOW, stub, systemPath, unstub } from "./system.ts";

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
}, 120_000 * SLOW);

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
  expect(a.twin(["profile", "language=en"]).code).toBe(0);
  sync(a);
  const joined = b.twin(["machines", "join", remote]);
  expect(joined.err).toBe("");
  expect(joined.code).toBe(0);
  expect(read(b, "profile/mode/SKILL.md")).toContain("owner of A");
  expect(profile(b)).toMatchObject({ name: "nok", radar: "ui", language: "en", maxRuns: 2, sources: { claudeCode: false } });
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
}, 120_000 * SLOW);

test("with nothing new, both computers settle on one commit and make no more", () => {
  for (const s of [a, b, a, b]) expect(sync(s).code).toBe(0);
  const settled = head(a);
  expect(head(b)).toBe(settled);
  for (const s of [b, a, b]) expect(sync(s).out).toContain("ไม่มีอะไรเปลี่ยน");
  expect([head(a), head(b)]).toEqual([settled, settled]);
}, 120_000 * SLOW);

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
}, 120_000 * SLOW);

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
}, 120_000 * SLOW);

test("a note edited on one computer survives being deleted on the other", () => {
  rmSync(join(a.repo, "notes/2026-12-03-b.md"));
  b.write("notes/2026-12-03-b.md", "---\nkind: fact\n---\n# b, still in use\n");
  for (const s of [a, b, a]) expect(sync(s).code).toBe(0);
  for (const s of [a, b]) expect(read(s, "notes/2026-12-03-b.md")).toContain("still in use");
}, 120_000 * SLOW);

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
}, 120_000 * SLOW);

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
}, 120_000 * SLOW);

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
    expect(dirname(files(c).find((f) => /^machines\/.+\//.test(f)) ?? "")).toMatch(/^machines\/.+\/profile$/);
  } finally {
    c.remove();
  }
}, 120_000 * SLOW);

const note = (text: string) => `---\nkind: fact\n---\n# ${text}\n`;
const everything = (s: Sandbox) => readdirSync(s.repo, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /[\\/](notes|profile|journal)([\\/]|$)/.test(f.parentPath)).map((f) => readFileSync(join(f.parentPath, f.name), "utf8")).join("\n");

function pair(work: (x: Sandbox, y: Sandbox, url: string) => void) {
  const [x, y] = [boot("twin-x-", "nok"), boot("twin-y-", "nok")];
  try {
    const url = join(x.work, "backup.git");
    Bun.spawnSync(["git", "init", "-q", "--bare", url]);
    x.git(x.repo, "remote", "add", "backup", url);
    x.twin(["profile", "onboarded=today"]);
    x.write("notes/base.md", note("base"));
    x.write("notes/sub/one.md", note("one"));
    x.write("profile/taste.md", "taste\n");
    expect(sync(x).code).toBe(0);
    expect(y.twin(["machines", "join", url]).code).toBe(0);
    expect(sync(x).code).toBe(0);
    work(x, y, url);
  } finally {
    for (const s of [x, y]) {
      Bun.spawnSync(["chmod", "-R", "u+rwX", s.work]);
      s.remove();
    }
  }
}

const settles = (x: Sandbox, y: Sandbox) => {
  for (const s of [x, y, x, y]) {
    const { code, out, err } = sync(s);
    expect([code, code ? `${out}${err}` : ""]).toEqual([0, ""]);
  }
  const at = head(x);
  for (const s of [y, x]) expect(sync(s).code).toBe(0);
  expect([head(x), head(y)]).toEqual([at, at]);
};

test("an edit made while a sync is writing is never overwritten", () =>
  pair((x, y) => {
    x.write("notes/base.md", note("from x"));
    expect(sync(x).code).toBe(0);
    y.write("notes/other.md", note("other"));
    const target = join(y.repo, "notes/base.md");
    stub(y.bin, "git", `case "$*" in *commit-tree*-p*-p*) printf 'typed during sync' > '${target}';; esac\nexec "${REAL_GIT}" "$@"`);
    const r = sync(y);
    expect(r.code).toBe(1);
    expect(r.out).toContain("ถูกแก้ระหว่าง sync");
    expect(read(y, "notes/base.md")).toBe("typed during sync");
    unstubGit(y);
    settles(x, y);
    for (const s of [x, y]) for (const text of ["from x", "typed during sync"]) expect(everything(s)).toContain(text);
  }), 120_000 * SLOW);

test("files that cannot be read, a folder that went missing and a repo inside notes stop the sync instead of deleting elsewhere", () =>
  pair((x, y) => {
    const refused = (undo: () => void) => {
      expect(sync(y).code).toBe(1);
      expect(sync(x).code).toBe(0);
      expect(has(x, "notes/sub/one.md")).toBe(true);
      undo();
      expect(sync(y).code).toBe(0);
    };
    if (!isWindows) {
      chmodSync(join(y.repo, "notes/sub"), 0);
      refused(() => chmodSync(join(y.repo, "notes/sub"), 0o755));
    }
    renameSync(join(y.repo, "notes"), join(y.work, "notes"));
    refused(() => renameSync(join(y.work, "notes"), join(y.repo, "notes")));
    y.git(join(y.repo, "notes/sub"), "init", "-q");
    y.git(join(y.repo, "notes/sub"), "commit", "-q", "--allow-empty", "-m", "x");
    refused(() => rmSync(join(y.repo, "notes/sub/.git"), { recursive: true }));
    expect(has(y, "notes/sub/one.md")).toBe(true);
  }), 120_000 * SLOW);

test("names that differ only by case, and a file named like a folder, keep every version and settle", () =>
  pair((x, y) => {
    x.write("notes/Todo.md", note("todo x"));
    y.write("notes/todo.md", note("todo y"));
    x.write("notes/Dir/a.md", note("dir x"));
    y.write("notes/dir/b.md", note("dir y"));
    x.write("notes/plan/x.md", note("plan folder"));
    y.write("notes/plan", "plan file");
    y.write("notes/swap/y.md", note("swap folder"));
    x.write("notes/swap", "swap file");
    settles(x, y);
    for (const s of [x, y]) for (const text of ["todo x", "todo y", "dir x", "dir y", "plan folder", "plan file", "swap folder", "swap file"]) expect(everything(s)).toContain(text);
  }), 120_000 * SLOW);

test.skipIf(isWindows)("a sync that stops half way still leaves the conflict copy", () =>
  pair((x, y) => {
    x.write("notes/base.md", note("x wins"));
    x.write("notes/sub/one.md", note("one from x"));
    expect(sync(x).code).toBe(0);
    y.write("notes/base.md", note("y version"));
    chmodSync(join(y.repo, "notes/sub"), 0o555);
    expect(sync(y).code).toBe(1);
    chmodSync(join(y.repo, "notes/sub"), 0o755);
    settles(x, y);
    for (const s of [x, y]) for (const text of ["x wins", "y version", "one from x"]) expect(everything(s)).toContain(text);
  }), 120_000 * SLOW);

test.if(canLinkFiles)("a file turned into a link stays a link there and a file here", () =>
  pair((x, y) => {
    x.write("notes/target.md", note("target"));
    rmSync(join(x.repo, "profile/taste.md"));
    symlinkSync("../notes/target.md", join(x.repo, "profile/taste.md"));
    settles(x, y);
    expect(read(x, "profile/taste.md")).toContain("target");
    expect(read(y, "profile/taste.md")).toBe("taste\n");
    expect(sync(y).out).toContain("เครื่องนี้เก็บไม่ได้ 1 ไฟล์");
  }), 120_000 * SLOW);

test("Windows line endings on one side do not turn an edit into a conflict", () =>
  pair((x, y) => {
    x.write("notes/base.md", "a\n\nb\n\nc\n");
    for (const s of [x, y]) expect(sync(s).code).toBe(0);
    x.write("notes/base.md", "a from x\n\nb\n\nc\n");
    y.write("notes/base.md", "a\r\n\r\nb\r\n\r\nc from y\r\n");
    settles(x, y);
    expect(read(x, "notes/base.md")).toBe("a from x\n\nb\n\nc from y\n");
    expect(has(x, "profile/conflicts")).toBe(false);
  }), 120_000 * SLOW);

test("a computer restored by the old steps is not joined on its own, and --main keeps its current files", () =>
  pair((x, _y, url) => {
    const z = boot("twin-z-", "nok");
    try {
      z.git(z.repo, "remote", "add", "backup", url);
      z.twin(["profile", "onboarded=today"]);
      z.write("profile/taste.md", "newer taste\n");
      const before = sync(z);
      expect(before.code).toBe(1);
      expect(before.out).toContain("machines join");
      expect(before.out).toContain("เครื่องหลัก");
      expect(read(z, "profile/taste.md")).toBe("newer taste\n");
      expect(z.twin(["machines", "join", url, "--main"]).code).toBe(0);
      expect(read(z, "profile/taste.md")).toBe("newer taste\n");
      expect(sync(x).out).toContain("เครื่องเสริม");
      settles(x, z);
    } finally {
      z.remove();
    }
  }), 120_000 * SLOW);

test("a joined computer can become the main one, and the old main steps down", () =>
  pair((x, y, url) => {
    x.write("journal/2026-12-01.md", "old main day\n");
    x.write(`journal/${today}.md`, "old main today\n");
    x.write("state/audit/ledger.jsonl", '{"date":"2026-12-01","prompts":5,"runs":[{"id":"x1"}]}\n');
    for (const s of [x, y]) expect(sync(s).code).toBe(0);
    y.write("state/audit/ledger.jsonl", '{"date":"2026-12-01","prompts":3,"runs":[{"id":"y1"}]}\n{"date":"2026-12-02"}\n');
    expect(y.twin(["machines", "join", url, "--main"]).code).toBe(0);
    prompt(y, "asked on new main");
    y.twin(["consent", "claudeCode", "on"]);
    expect(y.twin(["sync", "journal"]).out).toContain("journal: ok");
    expect(sync(y).out).toContain("เครื่องหลัก");
    expect(sync(x).out).toContain("เครื่องเสริม");
    settles(x, y);
    for (const s of [x, y]) {
      expect(read(s, `journal/${today}.md`)).toBe("old main today\n");
      expect(everything(s)).toContain("asked on new main");
    }
    expect(read(y, "state/audit/ledger.jsonl").trim().split("\n").map((l) => JSON.parse(l))).toEqual([{ date: "2026-12-01", prompts: 5, runs: [{ id: "x1" }, { id: "y1" }] }, { date: "2026-12-02" }]);
    rmSync(join(x.repo, "profile/machine.json"));
    expect(sync(x).code).toBe(1);
    expect(x.twin(["machines", "join", url]).code).toBe(0);
    expect(sync(x).out).toContain("เครื่องเสริม");
  }), 120_000 * SLOW);

test("syncs started together take turns", async () => {
  a.write("notes/together.md", note("together"));
  const env = { ...process.env, HOME: a.home, PATH: systemPath(), TWIN_LANG: "th" };
  const runs = [1, 2, 3].map(() => Bun.spawn([process.execPath, join(a.repo, "twin.ts"), "machines"], { cwd: a.repo, env, stdout: "ignore", stderr: "ignore" }).exited);
  expect(await Promise.all(runs)).toEqual([0, 0, 0]);
}, 120_000 * SLOW);

const stubGit = (s: Sandbox, body: string) => stub(s.bin, "git", `${body}\nexec "${REAL_GIT}" "$@"`);
const unstubGit = (s: Sandbox) => unstub(s.bin, "git");

test("a promotion whose push fails is finished by the next sync, and one main is left", () =>
  pair((x, y, url) => {
    stubGit(y, 'case "$*" in *" push "*) echo "fatal: network down" >&2; exit 1;; esac');
    expect(y.twin(["machines", "join", url, "--main"]).code).toBe(1);
    unstubGit(y);
    x.write("notes/more.md", note("more"));
    expect(sync(x).code).toBe(0);
    settles(y, x);
    expect(sync(y).out).toContain("เครื่องหลัก");
    expect(sync(x).out).toContain("เครื่องเสริม");
    expect(y.twin(["machines", "join", url, "--main"]).code).toBe(0);
    expect(x.twin(["machines", "join", url, "--main"]).code).toBe(0);
    expect(sync(y).out).toContain("เครื่องเสริม");
    expect(sync(x).out).toContain("เครื่องหลัก");
    settles(x, y);
  }), 120_000 * SLOW);

test.if(canLinkFiles)("a file that was a link elsewhere can be edited here and there without blocking the sync", () =>
  pair((x, y) => {
    rmSync(join(x.repo, "profile/taste.md"));
    symlinkSync("../notes/base.md", join(x.repo, "profile/taste.md"));
    settles(x, y);
    y.write("profile/taste.md", "taste from y\n");
    settles(y, x);
    rmSync(join(x.repo, "profile/taste.md"), { force: true });
    x.write("profile/taste.md", "taste from x\n");
    x.write("notes/new.md", note("new"));
    settles(x, y);
    expect(read(y, "profile/taste.md")).toBe("taste from x\n");
    expect(has(y, "notes/new.md")).toBe(true);
  }), 120_000 * SLOW);

test("files put where another computer has its own git repo stay here and do not block the sync, also after the repo is gone", () =>
  pair((x, y) => {
    const skill = join(x.repo, "profile/skills/foo");
    mkdirSync(skill, { recursive: true });
    x.git(skill, "init", "-q");
    x.write("profile/skills/foo/SKILL.md", "from x\n");
    x.git(skill, "add", "-A");
    x.git(skill, "commit", "-q", "-m", "x");
    settles(x, y);
    y.write("profile/skills/foo/SKILL.md", "from y\n");
    x.write("notes/new.md", note("new"));
    settles(x, y);
    expect(has(y, "notes/new.md")).toBe(true);
    expect(read(y, "profile/skills/foo/SKILL.md")).toBe("from y\n");
    rmSync(join(skill, ".git"), { recursive: true });
    for (const s of [x, y, y]) sync(s);
    settles(x, y);
    for (const s of [x, y]) for (const text of ["from x", "from y"]) expect(everything(s)).toContain(text);
  }), 120_000 * SLOW);

test.skipIf(isWindows)("a sync stopped while a folder is respelled loses nothing", () =>
  pair((x, y) => {
    x.write("notes/proj/a.md", note("a"));
    x.write("notes/sub/one.md", note("one changed"));
    expect(sync(x).code).toBe(0);
    y.write("notes/Proj/only.md", note("only copy"));
    chmodSync(join(y.repo, "notes/sub"), 0o555);
    expect(sync(y).code).toBe(1);
    chmodSync(join(y.repo, "notes/sub"), 0o755);
    settles(y, x);
    for (const s of [x, y]) for (const text of ["only copy", "one changed"]) expect(everything(s)).toContain(text);
  }), 120_000 * SLOW);

test("on a single computer, a repo inside a skill, a missing folder or an unreadable one does not stop the backup of the rest", () => {
  const s = boot("twin-one-", "nok");
  try {
    s.write("profile/skills/foo/SKILL.md", "skill\n");
    s.write("journal/2026-12-01.md", "day\n");
    s.write("notes/locked/a.md", note("locked"));
    s.write("notes/a.md", note("a"));
    s.twin(["machines"]);
    s.git(join(s.repo, "profile/skills/foo"), "init", "-q");
    s.git(join(s.repo, "profile/skills/foo"), "commit", "-q", "--allow-empty", "-m", "x");
    rmSync(join(s.repo, "journal"), { recursive: true });
    chmodSync(join(s.repo, "notes/locked"), 0);
    s.write("notes/b.md", note("b"));
    const r = sync(s);
    chmodSync(join(s.repo, "notes/locked"), 0o755);
    expect(r.code).toBe(0);
    expect(files(s)).toContain("notes/b.md");
  } finally {
    s.remove();
  }
}, 120_000 * SLOW);

test("a file named like an empty folder, or like a folder of pictures, does not block the sync", () =>
  pair((x, y) => {
    mkdirSync(join(y.repo, "notes/empty/deep"), { recursive: true });
    y.write("notes/pictures/shot.png", "png");
    x.write("notes/empty", "a file\n");
    x.write("notes/pictures", "another file\n");
    settles(x, y);
    expect(read(y, "notes/empty")).toBe("a file\n");
    expect(read(y, "notes/pictures/shot.png")).toBe("png");
    expect(read(x, "notes/pictures")).toBe("another file\n");
    rmSync(join(x.repo, "notes/pictures"));
    settles(x, y);
    expect(read(y, "notes/pictures/shot.png")).toBe("png");
  }), 120_000 * SLOW);

test("a backup kept on this computer is said in the owner's language, and still known as one after the language changes", () => {
  const s = boot("twin-words-", "nok");
  try {
    const isKeptHere = (language: string) =>
      Bun.spawnSync([process.execPath, "-e", 'console.log((await import("./lib/backup.ts")).lastBackup()?.isKeptHere)'], { cwd: s.repo, env: { ...process.env, HOME: s.home, TWIN_LANG: language } }).stdout.toString().trim();
    const english = s.twin(["machines"], "", { TWIN_LANG: "en" }).out;
    expect(english).toContain('there is no remote "backup" (git remote add backup <private repo>), so it is kept on this computer only');
    expect(english).not.toMatch(/\p{Script=Thai}/u);
    expect(isKeptHere("th")).toBe("true");
    s.twin(["machines"]);
    expect(isKeptHere("en")).toBe("true");
  } finally {
    s.remove();
  }
}, 120_000 * SLOW);

test("what a page remembers reaches the other computer, and different keys changed on both lose nothing", () =>
  pair((x, y) => {
    x.write("profile/pages/water/store/cups.json", "1");
    x.write("profile/pages/water/store/tea.json", "1");
    settles(x, y);
    expect(read(y, "profile/pages/water/store/cups.json")).toBe("1");
    x.write("profile/pages/water/store/cups.json", "5");
    y.write("profile/pages/water/store/tea.json", "7");
    settles(x, y);
    for (const s of [x, y]) expect([read(s, "profile/pages/water/store/cups.json"), read(s, "profile/pages/water/store/tea.json")]).toEqual(["5", "7"]);
    const step = (line: string, at: number, written: number) => JSON.stringify({ twin: 1, at: written, value: { at, line } });
    x.write("profile/pages/water/store/step.json", step("first", 1, 100));
    settles(x, y);
    x.write("profile/pages/water/store/step.json", step("newest", 2, 300));
    y.write("profile/pages/water/store/step.json", step("older", 7, 200));
    settles(x, y);
    for (const s of [x, y]) expect(JSON.parse(read(s, "profile/pages/water/store/step.json")).value.line).toBe("newest");
    expect(files(x).filter((f) => f.includes("conflicts"))).toEqual([]);
  }), 120_000 * SLOW);

test("one bill paid on one computer and corrected on the other keeps both, and a bill taken off does not come back from a draft", () =>
  pair((x, y) => {
    const bill = (name: string) => `profile/pages/home/store/bill.${name}.json`, draft = "profile/pages/draft-home/store/bill.bin.json";
    const saved = (value: object, at: number) => JSON.stringify({ twin: 1, at, value });
    const paper = { name: "Paper", amount: 655, paid: null };
    x.write(bill("paper"), saved(paper, 1));
    x.write(bill("bin"), saved({ name: "Bin", amount: 300 }, 1));
    x.write("notes/2026-12-26-one.md", "one\n");
    settles(x, y);
    x.write(draft, saved({ name: "Bin", amount: 300 }, 1));
    x.write(bill("paper"), saved({ ...paper, paid: "2026-12-26" }, 2));
    y.write(bill("paper"), saved({ ...paper, amount: 680 }, 3));
    rmSync(join(y.repo, bill("bin")));
    settles(x, y);
    for (const s of [x, y]) {
      expect(JSON.parse(read(s, bill("paper")))).toEqual({ twin: 1, at: 3, value: { ...paper, amount: 680, paid: "2026-12-26" } });
      expect([bill("bin"), draft].filter((file) => existsSync(join(s.repo, file)))).toEqual([]);
    }
    expect(files(x).filter((f) => f.includes("conflicts"))).toEqual([]);
  }), 120_000 * SLOW);

test("a bill corrected on one computer after it was deleted on the other stays, whichever computer was used last", () =>
  pair((x, y) => {
    x.write("profile/pages/home/page.ts", 'import { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Home" });\n');
    x.write("profile/pages/home/index.html", "<!doctype html><p>Home</p>");
    const keep = (s: Sandbox, bills: unknown) => {
      const said = Bun.spawnSync([process.execPath, "-e", `const { setStored } = await import("./lib/store.ts"); console.log(setStored("home", "bills", ${JSON.stringify(bills)}).state);`], { cwd: s.repo });
      expect(said.stdout.toString().trim()).toBe("done");
    };
    const paper = { id: "paper", amount: 960 }, fan = { id: "fan", amount: 850 };
    keep(x, [paper, fan]);
    settles(x, y);
    keep(x, [fan]);
    keep(y, [{ ...paper, amount: 1_020 }, fan]);
    keep(x, [{ ...fan, paid: true }]);
    settles(x, y);
    for (const s of [x, y]) expect(JSON.parse(read(s, "profile/pages/home/store/bills.json")).value).toEqual([{ ...paper, amount: 1_020 }, { ...fan, paid: true }]);
  }), 120_000 * SLOW);

test("an amount and a widget's place changed on both computers follow the later change, though the first computer did something else to the same thing afterwards", () =>
  pair((x, y) => {
    x.write("profile/pages/home/page.ts", 'import { definePage } from "../../../lib/page.ts";\nexport default definePage({ title: "Home" });\n');
    x.write("profile/pages/home/index.html", "<!doctype html><p>Home</p>");
    const keep = (s: Sandbox, key: string, value: unknown) => {
      const said = Bun.spawnSync([process.execPath, "-e", `const { setStored } = await import("./lib/store.ts"); console.log(setStored("home", ${JSON.stringify(key)}, ${JSON.stringify(value)}).state);`], { cwd: s.repo });
      expect(said.stdout.toString().trim()).toBe("done");
    };
    const paper = { id: "paper", name: "Paper", amount: 960 }, base = ["bills", "budget"];
    const at = (order: string[]) => ({ base, order, renamed: {}, off: [] });
    keep(x, "bills", [paper]);
    keep(x, "twin.order", at(["bills", "budget", "# Office", "# Later", "# Old"]));
    settles(x, y);
    keep(x, "bills", [{ ...paper, amount: 1_000 }]);
    keep(x, "twin.order", at(["bills", "# Office", "budget", "# Later", "# Old"]));
    keep(y, "bills", [{ ...paper, amount: 1_020 }]);
    keep(y, "twin.order", at(["bills", "# Office", "# Later", "budget", "# Old"]));
    keep(x, "bills", [{ ...paper, amount: 1_000, name: "Paper A4" }]);
    keep(x, "twin.order", at(["bills", "# Office", "budget", "# Later"]));
    settles(x, y);
    const valueOf = (s: Sandbox, key: string) => JSON.parse(read(s, `profile/pages/home/store/${key}.json`)).value;
    for (const s of [x, y]) {
      expect(valueOf(s, "bills")).toEqual([{ ...paper, amount: 1_020, name: "Paper A4" }]);
      expect(valueOf(s, "twin.order").order).toEqual(["bills", "# Office", "# Later", "budget"]);
    }
  }), 120_000 * SLOW);

test("widgets arranged on two computers keep the group made on one and the newest order, and what was picked on each is kept", () =>
  pair((x, y) => {
    const order = "profile/pages/home/store/twin.order.json", taste = "profile/pages/taste.md";
    const saved = (ids: string[], at: number) => JSON.stringify({ twin: 1, at, value: { base: ["a", "b", "c"], order: ids } });
    x.write(order, saved(["a", "b", "c"], 1));
    x.write(taste, "# Taste\n\n- one\n");
    settles(x, y);
    x.write(order, saved(["c", "a", "b"], 3));
    y.write(order, saved(["a", "# Mine", "b", "c"], 2));
    x.write(taste, "# Taste\n\n- one\n- from x\n");
    y.write(taste, "# Taste\n\n- one\n- from y\n");
    settles(x, y);
    for (const s of [x, y]) {
      expect(JSON.parse(read(s, order)).value.order).toEqual(["a", "# Mine", "c", "b"]);
      expect(read(s, taste).split("\n").filter((l) => l.startsWith("- ")).sort()).toEqual(["- from x", "- from y", "- one"]);
    }
    expect(files(x).filter((f) => f.includes("conflicts"))).toEqual([]);
  }), 120_000 * SLOW);

test("the backup keeps every byte of the owner's files, the line ends of Windows included", () => {
  const attributes = readFileSync(join(import.meta.dir, "../.gitattributes"), "utf8");
  a.write(".gitattributes", attributes);
  for (const file of ["notes/2026-12-03-list.csv", "profile/pages/taste.md", "journal/2026-12-03.md"]) {
    a.write(file, "one\r\ntwo\r\n");
    expect(sync(a).code).toBe(0);
    expect(a.git(a.repo, "cat-file", "-s", `refs/twin/backup:${file}`)).toBe("10");
    rmSync(join(a.repo, file));
  }
}, 60_000);
