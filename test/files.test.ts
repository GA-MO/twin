import { afterAll, beforeAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { moveFor } from "../lib/files.ts";
import { sandbox, type Sandbox } from "./harness.ts";
import { isWindows, linkDir, SLOW, stub } from "./system.ts";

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
  const at = github.replaceAll("\\", "/");
  const releases = `${at}/releases`;
  stub(
    s.bin,
    "gh",
    `if [ -f '${at}/signed-out' ]; then echo 'To get started with GitHub CLI, please run: gh auth login' >&2; exit 4; fi
case "$1 $2" in
  'repo view') if [ -f '${at}/public' ]; then echo '{"isPrivate":false}'; else echo '{"isPrivate":true}'; fi;;
  'release create') mkdir -p '${releases}'/"$3";;
  'release view') if [ -f '${at}/no-view' ] || [ ! -d '${releases}'/"$3" ]; then echo 'release not found' >&2; exit 1; fi; ls '${releases}'/"$3" | awk 'BEGIN{printf "{\\"assets\\":["}{printf "%s{\\"name\\":\\"%s\\",\\"state\\":\\"uploaded\\"}",(NR>1?",":""),$0}END{print "]}"}';;
  'release upload') if [ ! -d '${releases}'/"$3" ]; then echo 'release not found' >&2; exit 1; fi; cp "$4" '${releases}'/"$3"/; if [ -f '${at}/on-upload' ]; then sh '${at}/on-upload'; fi;;
  'release download') if [ -f '${at}/no-download' ]; then echo 'no downloads' >&2; exit 1; fi; cp '${releases}'/"$3"/"$7" "$9"/ || exit 1; if [ -f '${at}/broken' ]; then d=$(mktemp -d); tar -xf "$9/$7" -C "$d"; for f in "$d"/*; do echo x >> "$f"; done; tar -cf "$9/$7" -C "$d" .; fi;;
  *) echo "unexpected: $*" >&2; exit 1;;
esac`,
  );
}

function boot(prefix: string, name: string): Sandbox {
  const s = sandbox(prefix);
  s.git(s.repo, "init", "-q", "-b", "main");
  expect(s.twin(["setup", name, "--no-schedule", "--no-sync"]).code).toBe(0);
  return s;
}

function onGithub(s: Sandbox) {
  writeFileSync(join(s.home, ".gitconfig"), `[url "${join(github, "backup.git").replaceAll("\\", "/")}"]\n\tinsteadOf = ${URL}\n`);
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
}, 120_000 * SLOW);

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
}, 60_000 * SLOW);

test("pictures go up in one pack, and a notes folder that goes missing does not take them out of the backup", () => {
  const out = sync(a).out;
  expect(out).toContain("ส่งขึ้น 3");
  expect(out).toContain("ในที่สำรองมี 3 ไฟล์");
  renameSync(join(a.repo, "notes"), join(a.repo, "notes-away"));
  expect(sync(a).out).toContain("ไม่พบโฟลเดอร์ notes");
  renameSync(join(a.repo, "notes-away"), join(a.repo, "notes"));
  expect(sync(a).out).not.toMatch(/ส่งขึ้น|ลบตาม/);
  expect(packs()).toHaveLength(1);
}, 60_000 * SLOW);

test("a new computer gets every picture as it was", () => {
  expect(gitDir(join(github, "backup.git"), "ls-tree", "-r", "--name-only", "twin-backup")).not.toContain(".png");
  const joined = b.twin(["machines", "join", URL]);
  expect(joined.err).toBe("");
  expect(joined.out).toContain("รับมา 3");
  for (const path of [PIC, COPY, CLIP]) expect(bytes(b, path)).toBe(bytes(a, path));
  expect(has(b, "notes/2026-12-01-ก่อน/.thumb")).toBe(false);
  expect(has(b, "notes/2026-12-01-ก่อน/node_modules")).toBe(false);
  expect(readdirSync(join(a.repo, "state")).filter((f) => f.startsWith(".files"))).toEqual([]);
}, 120_000 * SLOW);

test("with nothing new, nothing is sent and the list of pictures does not change", () => {
  const tip = () => gitDir(join(github, "backup.git"), "rev-parse", "twin-files");
  const before = tip();
  for (const s of [a, b, a]) expect(sync(s).out).not.toMatch(/ส่งขึ้น|รับมา|ลบตาม/);
  expect(tip()).toBe(before);
  expect(packs()).toHaveLength(1);
}, 60_000 * SLOW);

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
}, 60_000 * SLOW);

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
  const [aside = ""] = readdirSync(join(b.repo, "notes/2026-12-01-ก่อน")).filter((f) => /^clip@.+\.mp4$/.test(f));
  put(b, `notes/2026-12-01-ก่อน/${aside}`, "worked on since");
  put(a, CLIP, "another cut by A");
  put(b, CLIP, "cut by B");
  for (const s of [a, b, a]) sync(s);
  for (const s of [a, b]) expect(bytes(s, `notes/2026-12-01-ก่อน/${aside}`)).toBe("worked on since");
}, 60_000 * SLOW);

test("a deletion on one computer loses to a change on the other", () => {
  rmSync(join(a.repo, CLIP));
  put(b, CLIP, "still wanted");
  for (const s of [a, b, a]) sync(s);
  for (const s of [a, b]) expect(bytes(s, CLIP)).toBe("still wanted");
}, 60_000 * SLOW);

test("a download that does not match is not written, and the next sync gets it", () => {
  put(a, "notes/2026-12-02-ใหม่/two.png", "two");
  sync(a);
  writeFileSync(join(github, "broken"), "");
  expect(sync(b).out).toContain("ไม่ตรงกับต้นฉบับ");
  expect(has(b, "notes/2026-12-02-ใหม่/two.png")).toBe(false);
  rmSync(join(github, "broken"));
  sync(b);
  expect(bytes(b, "notes/2026-12-02-ใหม่/two.png")).toBe("two");
}, 60_000 * SLOW);

test("a missing notes folder, or a list of pictures that was removed from GitHub, deletes nothing anywhere", () => {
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
}, 120_000 * SLOW);

test("a list that points outside notes is refused whole", () => {
  const at = bare();
  const index = JSON.parse(gitDir(at, "show", "twin-files:index.json"));
  const [sha] = Object.keys(index.stored);
  index.files["notes/../profile/evil.png"] = sha;
  const blob = Bun.spawnSync(["git", "-C", at, "hash-object", "-w", "--stdin"], { stdin: new Blob([JSON.stringify(index)]) }).stdout.toString().trim();
  const tree = Bun.spawnSync(["git", "-C", at, "mktree"], { stdin: new Blob([`100644 blob ${blob}\tindex.json\n`]) }).stdout.toString().trim();
  const good = gitDir(at, "rev-parse", "twin-files");
  const bad = b.git(at, "commit-tree", tree, "-p", good, "-m", "x");
  gitDir(at, "update-ref", "refs/heads/twin-files", bad);
  expect(sync(b).out).toContain("อ่านรายการรูปในที่สำรองไม่ได้");
  expect(has(b, "profile/evil.png")).toBe(false);
  gitDir(at, "update-ref", "refs/heads/twin-files", good);
}, 60_000 * SLOW);

const bare = () => join(github, "backup.git");
const many = (n: number, folder: string) => Array.from({ length: n }, (_, i) => `notes/${folder}/${i}.png`);
const names = () => Object.keys(JSON.parse(gitDir(bare(), "show", "twin-files:index.json")).files);

test("tags of the backup repo never come into this one", () => {
  for (const s of [a, b]) expect(s.git(s.repo, "config", "--get", "remote.backup.tagOpt")).toBe("--no-tags");
});

test("the list removed from GitHub in the middle of an upload deletes nothing in the syncs after it", () => {
  const before = readdirSync(join(a.repo, "notes"), { recursive: true }).length;
  put(a, "notes/2026-12-03-mid/new.png", "arrives while the list goes away");
  writeFileSync(join(github, "on-upload"), `git -C '${bare().replaceAll("\\", "/")}' update-ref -d refs/heads/twin-files\n`);
  expect(sync(a).out).toContain("ถูกลบหรือสร้างใหม่ระหว่าง sync");
  rmSync(join(github, "on-upload"));
  for (const s of [a, b, a]) sync(s);
  expect(readdirSync(join(a.repo, "notes"), { recursive: true })).toHaveLength(before + 2);
  expect(bytes(b, "notes/2026-12-03-mid/new.png")).toBe("arrives while the list goes away");
}, 120_000 * SLOW);

test("a push that fails after the upload does not send the same content again", () => {
  put(a, "notes/2026-12-03-mid/once.png", "sent once");
  const hook = join(bare(), "hooks/update");
  writeFileSync(hook, '#!/bin/sh\n[ "$1" != refs/heads/twin-files ]\n', { mode: 0o755 });
  const before = packs().length;
  for (const _ of [1, 2]) expect(sync(a).out).toContain("⚠");
  rmSync(hook);
  expect(sync(a).out).toContain("ส่งขึ้น 1");
  expect(packs()).toHaveLength(before + 1);
  sync(b);
  expect(bytes(b, "notes/2026-12-03-mid/once.png")).toBe("sent once");
}, 120_000 * SLOW);

test("a folder that is a link on one computer is left alone on both", () => {
  const away = join(b.work, "away");
  mkdirSync(away);
  linkDir(away, join(b.repo, "notes/2026-12-04-linked"));
  put(a, "notes/2026-12-04-linked/real.png", "real");
  for (const s of [a, b, b, a]) sync(s);
  expect(readdirSync(away)).toEqual([]);
  expect(bytes(a, "notes/2026-12-04-linked/real.png")).toBe("real");
  expect(names()).toContain("notes/2026-12-04-linked/real.png");
  rmSync(join(b.repo, "notes/2026-12-04-linked"));
  sync(b);
  expect(bytes(b, "notes/2026-12-04-linked/real.png")).toBe("real");
}, 120_000 * SLOW);

test("many pictures gone at once stay in the backup until the owner says which it was", () => {
  const shots = many(40, "2026-12-05-shots");
  for (const path of shots) put(a, path, `shot ${path}`);
  for (const s of [a, b]) sync(s);
  rmSync(join(a.repo, "notes/2026-12-05-shots"), { recursive: true });
  const stopped = sync(a).out;
  expect(stopped).toContain("รูปหายไปจากเครื่องนี้ 40");
  sync(b);
  for (const path of shots) expect(has(b, path)).toBe(true);
  expect(a.twin(["machines", "--restore"]).out).toContain("รับมา 40");
  for (const path of shots) expect(bytes(a, path)).toBe(`shot ${path}`);
  rmSync(join(a.repo, "notes/2026-12-05-shots"), { recursive: true });
  expect(a.twin(["machines", "--deleted"]).out).toContain("ลบตาม 40");
  sync(b);
  expect(has(b, "notes/2026-12-05-shots")).toBe(false);
}, 120_000 * SLOW);

test("moving a big folder is not a deletion, and the other computer moves its own copies without a download", () => {
  const shots = many(40, "2026-12-06-old");
  for (const path of shots) put(a, path, `moved ${path}`);
  for (const s of [a, b]) sync(s);
  renameSync(join(a.repo, "notes/2026-12-06-old"), join(a.repo, "notes/2026-12-06-new"));
  const before = packs().length;
  expect(sync(a).out).not.toContain("⚠");
  expect(packs()).toHaveLength(before);
  writeFileSync(join(github, "no-download"), "");
  expect(sync(b).out).not.toContain("⚠");
  rmSync(join(github, "no-download"));
  expect(readdirSync(join(b.repo, "notes/2026-12-06-new"))).toHaveLength(40);
  expect(has(b, "notes/2026-12-06-old")).toBe(false);
}, 120_000 * SLOW);

test("a pack deleted on GitHub is noticed, and the pictures go up again", () => {
  put(a, "notes/2026-12-07-pack/x.png", "in a pack of its own");
  const before = packs();
  sync(a);
  const [added] = packs().filter((p) => !before.includes(p));
  rmSync(join(github, "releases", String(added)));
  expect(sync(a).out).toContain("ส่งขึ้น 1");
  sync(b);
  expect(bytes(b, "notes/2026-12-07-pack/x.png")).toBe("in a pack of its own");
}, 60_000 * SLOW);

test("one damaged pack does not stop the other pictures, in or out", () => {
  const before = packs();
  put(a, "notes/2026-12-08-bad/a.png", "damaged on the way");
  sync(a);
  const [bad] = packs().filter((p) => !before.includes(p));
  put(a, "notes/2026-12-08-bad/b.png", "fine");
  sync(a);
  const file = join(github, "releases", String(bad));
  const good = readFileSync(file);
  writeFileSync(file, "not a tar");
  put(b, "notes/2026-12-08-bad/c.png", "from B");
  const out = sync(b).out;
  expect(out).toContain("⚠");
  expect(out).toContain("ส่งขึ้น 1");
  expect(bytes(b, "notes/2026-12-08-bad/b.png")).toBe("fine");
  expect(has(b, "notes/2026-12-08-bad/a.png")).toBe(false);
  writeFileSync(file, good);
  for (const s of [b, a]) expect(sync(s).out).not.toContain("⚠");
  expect(bytes(b, "notes/2026-12-08-bad/a.png")).toBe("damaged on the way");
  expect(bytes(a, "notes/2026-12-08-bad/c.png")).toBe("from B");
}, 120_000 * SLOW);

test("a folder respelled in capitals, or in another accent form, settles", () => {
  const folder = join(a.repo, "notes/2026-12-09-trip");
  put(a, "notes/2026-12-09-trip/é.png", "trip");
  a.write("notes/2026-12-09-trip/plan.txt", "plan");
  for (const s of [a, b]) sync(s);
  renameSync(folder, `${folder}-tmp`);
  renameSync(`${folder}-tmp`, join(a.repo, "notes/2026-12-09-TRIP"));
  put(a, "notes/2026-12-09-TRIP/later.png", "later");
  for (const s of [a, b, a, b]) sync(s);
  for (const s of [a, b, a, b]) expect(sync(s).out).not.toMatch(/ส่งขึ้น|รับมา|ลบตาม|⚠/);
  for (const s of [a, b]) expect(readdirSync(join(s.repo, "notes"), { recursive: true }).filter((f) => /trip.*png$/i.test(String(f)))).toHaveLength(2);
}, 120_000 * SLOW);

const pictures = (s: Sandbox) => readdirSync(join(s.repo, "notes"), { recursive: true }).map((f) => String(f).replaceAll("\\", "/")).filter((f) => /\.(png|mp4)$/i.test(f) && !/\.thumb|node_modules/.test(f)).sort();

test("--deleted on a computer that never had the pictures does not delete them where they still are", () => {
  const before = packs();
  for (const path of many(30, "2026-12-10-only")) put(a, path, `only here ${path}`);
  sync(a);
  for (const pack of packs().filter((p) => !before.includes(p))) rmSync(join(github, "releases", String(pack)));
  expect(sync(b).out).toContain("เนื้อไฟล์ของ 30 รูปหายจาก GitHub");
  b.twin(["machines", "--deleted"]);
  for (const s of [a, b]) sync(s);
  for (const s of [a, b]) for (const path of many(30, "2026-12-10-only")) expect(bytes(s, path)).toBe(`only here ${path}`);
}, 120_000 * SLOW);

test("GitHub saying by mistake that the packs are gone loses nothing", () => {
  const stored = () => Object.keys(JSON.parse(gitDir(bare(), "show", "twin-files:index.json")).stored).length;
  const [before, held] = [pictures(b), stored()];
  writeFileSync(join(github, "no-view"), "");
  put(b, "notes/2026-12-11-mistake.png", "sent meanwhile");
  rmSync(join(b.repo, "notes/2026-12-10-only"), { recursive: true });
  expect(sync(b).out).toContain("รูปหายไปจากเครื่องนี้ 30");
  rmSync(join(github, "no-view"));
  expect(stored()).toBeGreaterThanOrEqual(held);
  expect(b.twin(["machines", "--restore"]).out).toContain("รับมา 30");
  sync(a);
  const folded = (paths: string[]) => paths.map((p) => p.toLowerCase()).sort();
  for (const s of [a, b]) expect(folded(pictures(s))).toEqual(folded([...before, "2026-12-11-mistake.png"]));
}, 120_000 * SLOW);

test("over 100 gone at once waits for the owner, however many there are", () => {
  const shots = many(330, "2026-12-12-lots");
  for (const path of shots) put(a, path, `lots ${path}`);
  sync(a);
  for (const path of shots.slice(0, 101)) rmSync(join(a.repo, path));
  expect(sync(a).out).toContain("รูปหายไปจากเครื่องนี้ 101");
  rmSync(join(a.repo, "notes/2026-12-12-lots"), { recursive: true });
  a.twin(["machines", "--deleted"]);
  sync(b);
}, 120_000 * SLOW);

test("something in the way of a picture holds up only that one, and only until it is gone", () => {
  b.write("notes/2026-12-13-way", "a file where the other has a folder\n");
  mkdirSync(join(b.repo, "notes/2026-12-13-dir/shot.png/deep"), { recursive: true });
  b.write("notes/2026-12-13-dir/shot.png/deep/note.txt", "text");
  put(a, "notes/2026-12-13-way/one.png", "one");
  put(a, "notes/2026-12-13-dir/shot.png", "shot");
  put(a, "notes/2026-12-13-dir/free.png", "free");
  sync(a);
  expect(sync(b).out).toContain("เครื่องนี้เก็บไม่ได้ 2 ไฟล์");
  expect(bytes(b, "notes/2026-12-13-dir/free.png")).toBe("free");
  rmSync(join(b.repo, "notes/2026-12-13-way"));
  rmSync(join(b.repo, "notes/2026-12-13-dir/shot.png"), { recursive: true });
  sync(b);
  expect(bytes(b, "notes/2026-12-13-way/one.png")).toBe("one");
  expect(bytes(b, "notes/2026-12-13-dir/shot.png")).toBe("shot");
}, 120_000 * SLOW);

test.skipIf(isWindows)("a link in a loop, and a picture or folder that cannot be read, do not hold up the rest or count as deleted", () => {
  const box = boot("twin-files-c-", "solo");
  try {
    mkdirSync(join(box.work, "hub"));
    Bun.spawnSync(["git", "init", "-q", "--bare", join(box.work, "hub/backup.git")]);
    writeFileSync(join(box.home, ".gitconfig"), `[url "${join(box.work, "hub/backup.git")}"]\n\tinsteadOf = ${URL}\n`);
    gh(box);
    box.git(box.repo, "remote", "add", "backup", URL);
    for (const name of ["shut/in.png", "locked.png", "fine.png"]) put(box, `notes/box/${name}`, name);
    writeFileSync(join(github, "signed-out"), "");
    sync(box);
    rmSync(join(github, "signed-out"));
    symlinkSync("loop", join(box.repo, "notes/box/loop"));
    chmodSync(join(box.repo, "notes/box/locked.png"), 0o000);
    put(box, "notes/box/changed.png", "new");
    const locked = sync(box).out;
    expect(locked).toContain("ส่งขึ้น 3");
    expect(locked).toContain("อ่านไม่ได้ 1 ไฟล์: notes/box/locked.png");
    chmodSync(join(box.repo, "notes/box/locked.png"), 0o644);
    sync(box);
    chmodSync(join(box.repo, "notes/box/shut"), 0o000);
    put(box, "notes/box/more.png", "more");
    const shut = sync(box).out;
    chmodSync(join(box.repo, "notes/box/shut"), 0o755);
    expect(shut).toContain("ส่งขึ้น 1");
    expect(shut).not.toContain("ลบตาม");
    expect(sync(box).out).toContain("ในที่สำรองมี");
    const index = JSON.parse(gitDir(join(box.work, "hub/backup.git"), "show", "twin-files:index.json"));
    expect(Object.keys(index.files).sort()).toEqual(["changed", "fine", "locked", "more", "shut/in"].map((n) => `notes/box/${n}.png`));
  } finally {
    box.remove();
  }
}, 120_000 * SLOW);

test("a clash whose download fails keeps both, even when the other side goes back to what it was", () => {
  const path = "notes/2026-12-14-back.png";
  put(a, path, "first");
  for (const s of [a, b]) sync(s);
  put(a, path, "second, by A");
  put(b, path, "second, by B");
  sync(a);
  writeFileSync(join(github, "no-download"), "");
  sync(b);
  rmSync(join(github, "no-download"));
  put(a, path, "first");
  for (const s of [a, b, a]) sync(s);
  for (const s of [a, b]) expect(bytes(s, path)).toBe("first");
  for (const s of [a, b]) expect(pictures(s).filter((f) => f.startsWith("2026-12-14-back@")).map((f) => bytes(s, `notes/${f}`))).toEqual(["second, by B"]);
}, 120_000 * SLOW);

test("a picture another computer sends under the same name during the upload is not counted as saved", () => {
  const sha = Object.values(JSON.parse(gitDir(bare(), "show", "twin-files:index.json")).files)[0];
  put(a, "notes/2026-12-15-race.png", "mine");
  const at = bare().replaceAll("\\", "/");
  const g = `git -C '${at}' -c user.name=t -c user.email=t@t`;
  writeFileSync(join(github, "on-upload"), `blob=$(${g} show twin-files:index.json | sed 's|"files": {|"files": { "notes/2026-12-15-race.png": "${sha}",|' | ${g} hash-object -w --stdin)
tree=$(printf '100644 blob %s\\tindex.json\\n' "$blob" | ${g} mktree)
${g} update-ref refs/heads/twin-files $(${g} commit-tree "$tree" -p twin-files -m race)
`);
  expect(sync(a).out).toContain("เหลืออีก 1 ไฟล์");
  rmSync(join(github, "on-upload"));
  expect(sync(a).out).toContain("แก้ชนกัน 1");
  for (const s of [b, a]) sync(s);
}, 120_000 * SLOW);

test("uninstall says what was never sent", () => {
  const out = a.twin(["uninstall"]).out;
  expect(out).toContain("ยังลบโฟลเดอร์นี้ไม่ได้");
  expect(out).toContain(".thumb/small.png");
}, 60_000 * SLOW);

test("uninstall says the folder is safe to delete only when the pictures are saved too", () => {
  writeFileSync(join(github, "signed-out"), "");
  put(b, "notes/2026-12-02-ใหม่/three.png", "three");
  const unsafe = b.twin(["uninstall"]).out;
  expect(unsafe).toContain("ยังลบโฟลเดอร์นี้ไม่ได้");
  rmSync(join(github, "signed-out"));
  expect(b.twin(["uninstall"]).out).toContain("ลบทั้งโฟลเดอร์นี้ได้");
}, 60_000 * SLOW);
