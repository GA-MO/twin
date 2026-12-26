import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { moveFor } from "../lib/files.ts";
import { sandbox, type Sandbox } from "./harness.ts";

const URL = "https://github.com/nok/backup.git";
const PIC = "notes/2026-12-01-ก่อน/ภาพ หน้าจอ 1.png";
const COPY = "notes/2026-12-01-ก่อน/deep/copy.PNG";
const CLIP = "notes/2026-12-01-ก่อน/clip.mp4";

let a: Sandbox;
let b: Sandbox;
let github = "";

const sync = (s: Sandbox) => s.twin(["machines"]);
const has = (s: Sandbox, rel: string) => existsSync(join(s.repo, rel));
const bytes = (s: Sandbox, rel: string) => readFileSync(join(s.repo, rel)).toString("latin1");
const packs = () => (existsSync(join(github, "releases")) ? readdirSync(join(github, "releases"), { recursive: true }).filter((f) => String(f).endsWith(".tar")) : []);
const put = (s: Sandbox, rel: string, content: string) => writeFileSync(s.write(rel, ""), Buffer.from(content, "latin1"));
const gitDir = (dir: string, ...args: string[]) => Bun.spawnSync(["git", "-C", dir, ...args]).stdout.toString().trim();

function gh(s: Sandbox) {
  const releases = join(github, "releases");
  writeFileSync(
    join(s.bin, "gh"),
    `#!/bin/sh
if [ -f '${github}/signed-out' ]; then echo 'To get started with GitHub CLI, please run: gh auth login' >&2; exit 4; fi
case "$1 $2" in
  'repo view') if [ -f '${github}/public' ]; then echo '{"isPrivate":false}'; else echo '{"isPrivate":true}'; fi;;
  'release create') mkdir -p '${releases}'/"$3";;
  'release upload') if [ ! -d '${releases}'/"$3" ]; then echo 'release not found' >&2; exit 1; fi; cp "$4" '${releases}'/"$3"/;;
  'release download') cp '${releases}'/"$3"/"$7" "$9"/ || exit 1; if [ -f '${github}/broken' ]; then d=$(mktemp -d); tar -xf "$9/$7" -C "$d"; for f in "$d"/*; do echo x >> "$f"; done; tar -cf "$9/$7" -C "$d" .; fi;;
  *) echo "unexpected: $*" >&2; exit 1;;
esac
`,
    { mode: 0o755 },
  );
}

function boot(prefix: string, name: string): Sandbox {
  const s = sandbox(prefix);
  s.git(s.repo, "init", "-q", "-b", "main");
  expect(s.twin(["setup", name, "--no-schedule", "--no-sync"]).code).toBe(0);
  return s;
}

function onGithub(s: Sandbox) {
  writeFileSync(join(s.home, ".gitconfig"), `[url "${join(github, "backup.git")}"]\n\tinsteadOf = ${URL}\n`);
  gh(s);
}

beforeAll(() => {
  a = boot("twin-files-a-", "nok");
  b = boot("twin-files-b-", "temp");
  github = join(a.work, "github");
  mkdirSync(github);
  Bun.spawnSync(["git", "init", "-q", "--bare", join(github, "backup.git")]);
  for (const s of [a, b]) onGithub(s);
  a.git(a.repo, "remote", "add", "backup", URL);
  a.twin(["profile", "onboarded=today"]);
  a.write("notes/2026-12-01-ก่อน.md", "---\nkind: fact\n---\n# ก่อน\n");
  put(a, PIC, "\x89PNG\0one\xff");
  put(a, COPY, "\x89PNG\0one\xff");
  put(a, CLIP, "clip");
  put(a, "notes/2026-12-01-ก่อน/.thumb/small.png", "small");
  put(a, "notes/2026-12-01-ก่อน/node_modules/x/icon.png", "icon");
}, 120_000);

afterAll(() => {
  a.remove();
  b.remove();
});

test("what happens to a picture follows what each side did since they last agreed", () => {
  const cases: [string | null, string | null, string | null, string][] = [
    [null, null, null, "settled"],
    [null, null, "x", "settled"],
    ["x", "x", null, "settled"],
    ["x", null, null, "send"],
    ["y", "x", "x", "send"],
    ["y", null, "x", "send"],
    [null, "x", null, "fetch"],
    ["x", "y", "x", "fetch"],
    [null, "y", "x", "fetch"],
    [null, "x", "x", "forget"],
    ["x", null, "x", "delete"],
    ["y", "z", "x", "clash"],
    ["y", "z", null, "clash"],
  ];
  for (const [here, there, synced, move] of cases) expect([here, there, synced, moveFor(here, there, synced)]).toEqual([here, there, synced, move]);
});

test("signed out of GitHub, or a public repo: the notes still go out, the pictures wait, and nothing is sent", () => {
  for (const [marker, words] of [["signed-out", "gh auth login"], ["public", "สาธารณะ"]] as const) {
    writeFileSync(join(github, marker), "");
    const r = sync(a);
    expect(r.code).toBe(0);
    expect(r.out).toContain("push backup twin-backup ok");
    expect(r.out).toContain(words);
    expect(packs()).toEqual([]);
    rmSync(join(github, marker));
  }
  expect(a.twin(["brief"]).out).not.toContain("ไม่ได้สำรองมาตั้งแต่");
}, 60_000);

test("pictures go up in one pack, and a notes folder that goes missing does not take them out of the backup", () => {
  const out = sync(a).out;
  expect(out).toContain("ส่งขึ้น 3");
  expect(out).toContain("ในที่สำรองมี 3 ไฟล์");
  renameSync(join(a.repo, "notes"), join(a.repo, "notes-away"));
  expect(sync(a).out).toContain("ไม่พบโฟลเดอร์ notes");
  renameSync(join(a.repo, "notes-away"), join(a.repo, "notes"));
  expect(sync(a).out).not.toMatch(/ส่งขึ้น|ลบตาม/);
  expect(packs()).toHaveLength(1);
}, 60_000);

test("a new computer gets every picture as it was", () => {
  expect(gitDir(join(github, "backup.git"), "ls-tree", "-r", "--name-only", "twin-backup")).not.toContain(".png");
  const joined = b.twin(["machines", "join", URL]);
  expect(joined.err).toBe("");
  expect(joined.out).toContain("รับมา 3");
  for (const path of [PIC, COPY, CLIP]) expect(bytes(b, path)).toBe(bytes(a, path));
  expect(has(b, "notes/2026-12-01-ก่อน/.thumb")).toBe(false);
  expect(has(b, "notes/2026-12-01-ก่อน/node_modules")).toBe(false);
  expect(existsSync(join(a.repo, "state/files"))).toBe(false);
}, 120_000);

test("with nothing new, nothing is sent and the list of pictures does not change", () => {
  const tip = () => gitDir(join(github, "backup.git"), "rev-parse", "twin-files");
  const before = tip();
  for (const s of [a, b, a]) expect(sync(s).out).not.toMatch(/ส่งขึ้น|รับมา|ลบตาม/);
  expect(tip()).toBe(before);
  expect(packs()).toHaveLength(1);
}, 60_000);

test("a change, a rename and a deletion reach the other computer, and a rename sends no content again", () => {
  put(a, CLIP, "clip, second cut");
  mkdirSync(join(a.repo, "notes/2026-12-02-ใหม่"));
  renameSync(join(a.repo, PIC), join(a.repo, "notes/2026-12-02-ใหม่/one.png"));
  rmSync(join(a.repo, COPY));
  sync(a);
  expect(packs()).toHaveLength(2);
  sync(b);
  expect(bytes(b, CLIP)).toBe("clip, second cut");
  expect(bytes(b, "notes/2026-12-02-ใหม่/one.png")).toBe("\x89PNG\0one\xff");
  expect(has(b, PIC)).toBe(false);
  expect(has(b, "notes/2026-12-01-ก่อน/deep")).toBe(false);
}, 60_000);

test("a picture changed on both computers is kept twice, on both", () => {
  put(a, CLIP, "cut by A");
  put(b, CLIP, "cut by B");
  sync(a);
  expect(sync(b).out).toContain("แก้ชนกัน 1");
  sync(a);
  for (const s of [a, b]) {
    expect(bytes(s, CLIP)).toBe("cut by A");
    const aside = readdirSync(join(s.repo, "notes/2026-12-01-ก่อน")).filter((f) => /^clip@.+\.mp4$/.test(f));
    expect(aside.map((f) => bytes(s, `notes/2026-12-01-ก่อน/${f}`))).toEqual(["cut by B"]);
  }
}, 60_000);

test("a deletion on one computer loses to a change on the other", () => {
  rmSync(join(a.repo, CLIP));
  put(b, CLIP, "still wanted");
  for (const s of [a, b, a]) sync(s);
  for (const s of [a, b]) expect(bytes(s, CLIP)).toBe("still wanted");
}, 60_000);

test("a download that does not match is not written, and the next sync gets it", () => {
  put(a, "notes/2026-12-02-ใหม่/two.png", "two");
  sync(a);
  writeFileSync(join(github, "broken"), "");
  expect(sync(b).out).toContain("ไม่ตรงกับต้นฉบับ");
  expect(has(b, "notes/2026-12-02-ใหม่/two.png")).toBe(false);
  rmSync(join(github, "broken"));
  sync(b);
  expect(bytes(b, "notes/2026-12-02-ใหม่/two.png")).toBe("two");
}, 60_000);

test("a missing notes folder, or a list of pictures that was removed from GitHub, deletes nothing anywhere", () => {
  const pictures = (s: Sandbox) => readdirSync(join(s.repo, "notes"), { recursive: true }).filter((f) => /\.(png|mp4)$/i.test(String(f)) && !/\.thumb|node_modules/.test(String(f))).sort();
  const before = pictures(b);
  renameSync(join(a.repo, "notes"), join(a.repo, "notes-away"));
  sync(a);
  sync(b);
  expect(pictures(b)).toEqual(before);
  rmSync(join(a.repo, "notes"), { recursive: true, force: true });
  renameSync(join(a.repo, "notes-away"), join(a.repo, "notes"));
  gitDir(join(github, "backup.git"), "update-ref", "-d", "refs/heads/twin-files");
  for (const s of [a, b, a]) sync(s);
  for (const s of [a, b]) expect(pictures(s)).toEqual(before);
}, 120_000);

test("a list that points outside notes is refused whole", () => {
  const bare = join(github, "backup.git");
  const index = JSON.parse(gitDir(bare, "show", "twin-files:index.json"));
  const [sha] = Object.keys(index.stored);
  index.files["notes/../profile/evil.png"] = sha;
  const blob = Bun.spawnSync(["git", "-C", bare, "hash-object", "-w", "--stdin"], { stdin: new Blob([JSON.stringify(index)]) }).stdout.toString().trim();
  const tree = Bun.spawnSync(["git", "-C", bare, "mktree"], { stdin: new Blob([`100644 blob ${blob}\tindex.json\n`]) }).stdout.toString().trim();
  const good = gitDir(bare, "rev-parse", "twin-files");
  const bad = b.git(bare, "commit-tree", tree, "-p", good, "-m", "x");
  gitDir(bare, "update-ref", "refs/heads/twin-files", bad);
  expect(sync(b).out).toContain("อ่านรายการรูปในที่สำรองไม่ได้");
  expect(has(b, "profile/evil.png")).toBe(false);
  gitDir(bare, "update-ref", "refs/heads/twin-files", good);
}, 60_000);

test("uninstall says the folder is safe to delete only when the pictures are saved too", () => {
  writeFileSync(join(github, "signed-out"), "");
  put(b, "notes/2026-12-02-ใหม่/three.png", "three");
  const unsafe = b.twin(["uninstall"]).out;
  expect(unsafe).toContain("ยังลบโฟลเดอร์นี้ไม่ได้");
  rmSync(join(github, "signed-out"));
  expect(b.twin(["uninstall"]).out).toContain("ลบทั้งโฟลเดอร์นี้ได้");
}, 60_000);
