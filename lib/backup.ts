import { appendFileSync, chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type Lang, tr } from "./lang.ts";
import { type Entry, MACHINE_REL, type Machine, newMachine, readMachine, writeMachine } from "./machine.ts";
import { readProfile, ROOT } from "./profile.ts";
import { z } from "zod";
import { DRAFT } from "./mods.ts";
import { bothKept } from "./store-merge.ts";

export const BACKUP_REF = "refs/twin/backup";
export const BACKUP_REMOTE = "backup";
const REMOTE_BRANCH = "refs/heads/twin-backup";
const TRACKING_REF = `refs/remotes/${BACKUP_REMOTE}/twin-backup`;
const SHARED = ["journal", "notes", "profile"];
const LEDGER = "state/audit/ledger.jsonl";
const OWN = ["profile/twin.json", LEDGER];
const PATHS = [...SHARED, LEDGER];
const MACHINES = "machines/";
const MAIN_MARK = `${MACHINES}main`;
const LOCK = join(ROOT, "state", "backup.lock");
const LOCK_STALE_MS = 30 * 60_000;
const LOCK_BEAT_MS = 5 * 60_000;
const LOCK_WAIT_MS = 2 * 60_000;
const CONFLICTS = "profile/conflicts";
const TASTE = "profile/pages/taste.md";
const PUSHED = `push ${BACKUP_REMOTE} twin-backup ok`;
const KEPT_HERE = { th: "จึงเก็บไว้ในเครื่อง", en: "so it is kept on this computer only" } satisfies Record<Lang, string>;
export const BACKUP_LOG = join(ROOT, "state", "backup.log");
const NO_PARENT = "0".repeat(40);
export const NETWORK_MS = 5 * 60_000;
export const ROUNDS = 3;
export const MEDIA = ["png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "bmp", "tif", "tiff", "psd", "mp4", "m4v", "mov", "webm", "mkv"];
const SKIPPED = [`:(exclude,glob)${MACHINE_REL}*`, ":(exclude)profile/imports", ":(exclude,glob)profile/**/conversations.json", ":(exclude,glob)profile/**/*.zip", ...MEDIA.map((ext) => `:(exclude,glob,icase)notes/**/*.${ext}`)];

export const isLeftOut = (path: string) => /(^|\/)conversations\.json$|\.zip$/.test(path);

type GitOptions = { env?: Record<string, string>; stdin?: string | Uint8Array<ArrayBuffer>; timeout?: number };
type GitResult = { ok: boolean; bytes: Uint8Array<ArrayBuffer>; text: string; err: string; why: string };

function whyIn(err: string): string {
  const lines = err.trim().split("\n");
  return lines.find((l) => !/^(warning|hint):/i.test(l)) ?? lines[0] ?? "";
}

export async function git(args: string[], { env, stdin, timeout }: GitOptions = {}): Promise<GitResult> {
  const p = Bun.spawn(["git", "-C", ROOT, "-c", "core.autocrlf=false", "-c", "core.longpaths=true", "-c", "core.protectNTFS=false", ...args], {
    env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...env },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
    ...(timeout ? { timeout } : {}),
  });
  const [bytes, err, code] = await Promise.all([new Response(p.stdout).bytes(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, bytes, text: new TextDecoder().decode(bytes), err: err.trim(), why: whyIn(err) || `git ${args[0]} exit ${code}` };
}

export async function must(what: string, args: string[], options?: GitOptions): Promise<GitResult> {
  const r = await git(args, options);
  if (!r.ok) throw new Error(tr(`${what} ล้ม: ${r.why}`, `${what} failed: ${r.why}`));
  return r;
}

const revision = async (ref: string) => (await git(["rev-parse", "-q", "--verify", ref])).text.trim() || null;

export async function identity(): Promise<Record<string, string>> {
  return (await git(["var", "GIT_COMMITTER_IDENT"])).ok ? {} : { GIT_AUTHOR_NAME: "twin", GIT_AUTHOR_EMAIL: "twin@localhost", GIT_COMMITTER_NAME: "twin", GIT_COMMITTER_EMAIL: "twin@localhost" };
}

export async function backupRemote(): Promise<string | null> {
  const remote = await git(["remote", "get-url", BACKUP_REMOTE]);
  return remote.ok ? remote.text.trim() : null;
}

type Tree = Map<string, Entry>;

const same = (a: Entry | undefined, b: Entry | undefined) => a?.blob === b?.blob && a?.mode === b?.mode;
const sameTree = (a: Tree, b: Tree) => a.size === b.size && [...a].every(([path, e]) => same(e, b.get(path)));

async function withIndex<T>(use: (env: Record<string, string>) => Promise<T>): Promise<T> {
  mkdirSync(join(ROOT, "state"), { recursive: true });
  const index = join(ROOT, "state", `backup-${process.pid}.index`);
  try {
    return await use({ GIT_INDEX_FILE: index });
  } finally {
    rmSync(index, { force: true });
    rmSync(`${index}.lock`, { force: true });
  }
}

async function readTree(commit: string | null): Promise<Tree> {
  if (!commit) return new Map();
  const listed = await must("ls-tree", ["ls-tree", "-r", "-z", commit]);
  return new Map(listed.text.split("\0").filter(Boolean).map((line) => {
    const at = line.indexOf("\t");
    const [mode = "", , blob = ""] = line.slice(0, at).split(" ");
    return [line.slice(at + 1), { mode, blob }] as const;
  }));
}

const writeTree = (tree: Tree) =>
  withIndex(async (env) => {
    const added = await must("update-index", ["update-index", "-z", "--index-info"], { env, stdin: [...tree].map(([path, e]) => `${e.mode} ${e.blob}\t${path}\0`).join("") });
    if (added.err) throw new Error(tr(`git เก็บบางไฟล์ไม่ได้ จึงยังไม่ sync: ${added.why}`, `git could not store some files, so nothing was synced: ${added.why}`));
    return (await must("write-tree", ["write-tree"], { env })).text.trim();
  });

const ownPath = (path: string, m: Machine) => (m.isMain ? path : `${MACHINES}${m.id}/${path}`);
const isOthers = (path: string, m: Machine) =>
  path === MAIN_MARK ? !m.isMain : path.startsWith(MACHINES) ? !path.startsWith(`${MACHINES}${m.id}/`) : !m.isMain && OWN.includes(path);
const isShared = (path: string) => SHARED.some((dir) => path.startsWith(`${dir}/`)) && !OWN.includes(path) && path !== MACHINE_REL;
const isRegular = (e: Entry) => e.mode.startsWith("100");
const isPresent = (path: string) => lstatSync(join(ROOT, path), { throwIfNoEntry: false }) !== undefined;
const fold = (path: string) => path.normalize("NFC").toLowerCase();
const parentsOf = (path: string) => path.split("/").slice(0, -1).map((_, i, dirs) => dirs.slice(0, i + 1).join("/"));

export function speller(paths: Iterable<string>) {
  const known = new Map<string, string>();
  for (const path of paths) for (const p of [path, ...parentsOf(path)]) if (!known.has(fold(p))) known.set(fold(p), p);
  return (path: string) => {
    for (const p of [path, ...parentsOf(path).reverse()]) {
      const spelled = known.get(fold(p));
      if (spelled) return spelled + path.slice(p.length);
    }
    return path;
  };
}

const CHANGING_MS = 300;
const UNREADABLE = /could not open|unable to|permission denied|cannot |failed to|error:/i;

const hasMachines = (tree: Tree) => [...tree.keys()].some((path) => path.startsWith(MACHINES));

async function onDisk(m: Machine, parent: Tree, isWatched: boolean): Promise<Tree> {
  const had = [...parent.keys()];
  const gone = isWatched && SHARED.find((dir) => !existsSync(join(ROOT, dir)) && had.some((path) => isShared(path) && path.startsWith(`${dir}/`)));
  if (gone) throw new Error(tr(`ไม่พบโฟลเดอร์ ${gone}/ ทั้งที่เคยมีไฟล์ จึงไม่ sync เพื่อไม่ให้เครื่องอื่นลบตาม · ถ้าตั้งใจลบทั้งหมด ให้สร้างโฟลเดอร์เปล่าไว้`, `the folder ${gone}/ is gone but it had files, so nothing was synced and the other computers keep theirs · if you meant to delete all of it, create an empty folder there`));
  const paths = PATHS.filter((p) => existsSync(join(ROOT, p)));
  const tree: Tree = new Map([...parent].filter(([path]) => isOthers(path, m)));
  if (m.isMain && m.joinedAt) tree.set(MAIN_MARK, { mode: "100644", blob: (await must("hash-object", ["hash-object", "-w", "--stdin"], { stdin: m.id })).text.trim() });
  const spell = speller(parent.keys());
  const links = Object.entries(m.unwritable).flatMap(([path, e]) => (e.mode === "160000" ? [path] : []));
  if (paths.length) {
    const listed = await withIndex(async (env) => {
      const add = ["add", "-f", "--", ...paths, ...SKIPPED];
      const first = await git(add, { env });
      if (!first.ok) await Bun.sleep(CHANGING_MS);
      const added = first.ok ? first : await must("add", add, { env });
      const problem = isWatched && added.err.split("\n").find((l) => UNREADABLE.test(l));
      if (problem) throw new Error(tr(`อ่านบางไฟล์ไม่ได้ จึงยังไม่ sync: ${problem}`, `some files cannot be read, so nothing was synced: ${problem}`));
      return (await must("ls-files", ["ls-files", "-s", "-z"], { env })).text;
    });
    for (const line of listed.split("\0").filter(Boolean)) {
      const at = line.indexOf("\t");
      const [mode = "", blob = ""] = line.slice(0, at).split(" ");
      const file = line.slice(at + 1);
      if (links.some((link) => file.startsWith(`${link}/`))) continue;
      if (isWatched && mode === "160000" && had.some((path) => path.startsWith(`${file}/`))) throw new Error(tr(`${file} กลายเป็น git repo ซ้อนอยู่ข้างใน จึงไม่ sync เพื่อไม่ให้เครื่องอื่นลบตาม · ลบโฟลเดอร์ .git ในนั้นออก`, `${file} has become a git repo of its own, so nothing was synced and the other computers keep theirs · delete the .git folder inside it`));
      const spelled = parent.has(file) ? file : spell(file);
      const path = OWN.includes(file) ? ownPath(file, m) : spelled !== file && isPresent(spelled) ? spelled : file;
      tree.set(path, { mode: process.platform === "win32" ? modeOnWindows(file, mode, blob, parent.get(path)) : mode, blob });
    }
  }
  for (const [path, { over, ...e }] of Object.entries(m.unwritable)) if ((tree.get(path)?.blob ?? null) === over) tree.set(path, e);
  return tree;
}

const LINK = "120000";
const isLink = (file: string) => lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() ?? false;
function modeOnWindows(file: string, mode: string, blob: string, was: Entry | undefined): string {
  if (isLink(join(ROOT, file))) return LINK;
  return was && (was.mode !== LINK || was.blob === blob) ? was.mode : mode;
}

const READERS = 8;
let reading = 0;
const waiting: (() => void)[] = [];
export async function limited<T>(work: () => Promise<T>): Promise<T> {
  if (reading >= READERS) await new Promise<void>((go) => waiting.push(go));
  else reading++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else reading--;
  }
}

const blobOf = async (e: Entry) => (await must("cat-file", ["cat-file", "blob", e.blob])).bytes;

function isJson(bytes: Uint8Array): boolean {
  try {
    JSON.parse(new TextDecoder().decode(bytes));
    return true;
  } catch {
    return false;
  }
}

const bytesOf = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));
const latin = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

const addBlob = async (stdin: Uint8Array<ArrayBuffer>) => (await must("hash-object", ["hash-object", "-w", "--stdin"], { stdin })).text.trim();

async function mergeText(path: string, base: Entry | undefined, ours: Entry, theirs: Entry): Promise<Entry | null> {
  const mode = base && base.mode === theirs.mode ? ours.mode : theirs.mode;
  if (!isRegular(ours) || !isRegular(theirs)) return null;
  if (ours.blob === theirs.blob) return { mode, blob: ours.blob };
  const files = ["ours", "base", "theirs"].map((side) => join(ROOT, "state", `merge-${process.pid}.${side}`));
  try {
    const sides = [latin(await blobOf(ours)), base && isRegular(base) ? latin(await blobOf(base)) : "", latin(await blobOf(theirs))];
    const isWindowsText = sides[2]!.includes("\r\n");
    const isMixed = sides[0]!.includes("\r\n") !== isWindowsText;
    files.forEach((file, i) => writeFileSync(file, bytesOf(isMixed ? sides[i]!.replaceAll("\r\n", "\n") : sides[i]!)));
    const merged = await git(["merge-file", "-p", ...(path === TASTE ? ["--union"] : []), ...files]);
    if (!merged.ok || (path.endsWith(".json") && !isJson(merged.bytes))) return null;
    const stdin = isMixed && isWindowsText ? bytesOf(latin(merged.bytes).replaceAll("\n", "\r\n")) : merged.bytes;
    return { mode, blob: await addBlob(stdin) };
  } finally {
    for (const file of files) rmSync(file, { force: true });
  }
}

const REMEMBERED = /^profile\/pages\/([^/]+)\/store\/([^/]+)\.json$/;
async function mergeKept(path: string, base: Entry | undefined, ours: Entry, theirs: Entry): Promise<Entry | null> {
  const key = REMEMBERED.exec(path)?.[2];
  if (!key || !isRegular(ours) || !isRegular(theirs)) return null;
  const textOf = async (e: Entry) => new TextDecoder().decode(await blobOf(e));
  const [mine, other] = [await textOf(ours), await textOf(theirs)];
  const text = bothKept(key, base && isRegular(base) ? await textOf(base) : null, mine, other);
  if (text === null) return null;
  if (text === mine || text === other) return text === mine ? ours : theirs;
  return { mode: ours.mode, blob: await addBlob(new TextEncoder().encode(text)) };
}

function dropFromDrafts(base: Tree, tree: Tree) {
  for (const path of base.keys()) {
    const [, page, key] = REMEMBERED.exec(path) ?? [];
    if (page && !tree.has(path)) tree.delete(`profile/pages/${DRAFT}${page}/store/${key}.json`);
  }
}

type Merged = { tree: Tree; conflicts: string[] };
type Side = "ours" | "theirs";

async function merge(base: Tree, ours: Tree, theirs: Tree, m: Machine, joining: { profileWinner: Side; isBlank: boolean } | null): Promise<Merged> {
  const picked: Tree = new Map();
  const conflicts = new Map<string, Entry>();
  const setAside = (path: string, e: Entry) => conflicts.set(`${CONFLICTS}/${path}.${e.blob.slice(0, 7)}`, e);
  const own = new Set([...OWN.map((path) => ownPath(path, m)), ...(m.isMain ? [MAIN_MARK] : [])]);
  const pick = async (path: string): Promise<Entry | undefined> => {
    const [b, o, t] = [base.get(path), ours.get(path), theirs.get(path)];
    if (own.has(path)) return o;
    if (isOthers(path, m)) return t;
    if (same(o, t) || same(t, b)) return o;
    if (same(o, b)) return t;
    if (!o || !t) return o ?? t;
    if (joining && !m.isMain && /^journal\/\d{4}-\d{2}-\d{2}\.md$/.test(path)) return t;
    const both = (await mergeKept(path, b, o, t)) ?? (await mergeText(path, b, o, t));
    if (both) return both;
    if (joining?.isBlank && path.startsWith("profile/")) return t;
    const [kept, aside] = joining?.profileWinner === "ours" ? [o, t] : [t, o];
    setAside(path, aside);
    return kept;
  };
  for (const path of new Set([...theirs.keys(), ...ours.keys()])) {
    const e = await pick(path);
    if (e) picked.set(path, e);
  }
  const tree: Tree = new Map();
  const spell = speller([...theirs.keys()].filter((path) => picked.has(path)));
  const taken = new Map<string, string>();
  for (const [path, e] of picked) {
    if (!isShared(path)) {
      tree.set(path, e);
      continue;
    }
    const dir = path.slice(0, path.lastIndexOf("/"));
    const at = theirs.has(path) ? path : spell(`${dir}/`).replace(/\/$/, "") + path.slice(dir.length);
    const holder = taken.get(fold(at));
    if (holder === undefined) {
      taken.set(fold(at), at);
      tree.set(at, e);
    } else if (tree.get(holder)?.blob !== e.blob) setAside(path, e);
  }
  const folders = new Set([...tree.keys()].filter(isShared).flatMap(parentsOf).map(fold));
  for (const [path, e] of [...tree])
    if (isShared(path) && folders.has(fold(path))) {
      tree.delete(path);
      setAside(path, e);
    }
  for (const [path, e] of conflicts) tree.set(path, e);
  dropFromDrafts(base, tree);
  return { tree, conflicts: [...conflicts.keys()] };
}

export const WINDOWS_CANNOT = /[<>:"|?*\\\u0000-\u001f]|[. ](?:\/|$)|(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|\/|$)/i;
export const WINDOWS_MAX_PATH = 259;
const cannotWrite = (path: string, e: Entry) => !isRegular(e) || (process.platform === "win32" && WINDOWS_CANNOT.test(path));
const isBadName = (path: string, why: unknown) =>
  (why instanceof Error && "code" in why && ["ENAMETOOLONG", "EINVAL", "EILSEQ"].includes(String(why.code))) || (process.platform === "win32" && join(ROOT, path).length > WINDOWS_MAX_PATH);

const linkText = (file: string) => (process.platform === "win32" ? readlinkSync(file).replaceAll("\\", "/") : readlinkSync(file));

async function isUntouched(path: string, expected: string | null): Promise<boolean> {
  const file = join(ROOT, path);
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat || expected === null) return !stat && expected === null;
  if (stat.isDirectory()) return false;
  const bytes = stat.isSymbolicLink() ? Buffer.from(linkText(file)) : readFileSync(file);
  const hash = new Bun.CryptoHasher(expected.length === 64 ? "sha256" : "sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  return hash === expected || (!stat.isSymbolicLink() && (await git(["hash-object", "--", path])).text.trim() === expected);
}

function removeFile(path: string) {
  rmSync(join(ROOT, path), { force: true });
  removeEmptyFolders(path);
}

export function removeEmptyFolders(path: string) {
  for (let dir = dirname(path); dir.includes("/"); dir = dirname(dir)) {
    if (!existsSync(join(ROOT, dir))) continue;
    if (readdirSync(join(ROOT, dir)).length) return;
    rmdirSync(join(ROOT, dir));
  }
}

function isFolderInUse(path: string): boolean {
  const dir = join(ROOT, path);
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  const inside = readdirSync(dir, { withFileTypes: true });
  if (inside.some((f) => !f.isDirectory()) || inside.filter((f) => isFolderInUse(`${path}/${f.name}`)).length) return true;
  rmdirSync(dir);
  return false;
}

export function writeFile(path: string, mode: string, bytes: Uint8Array) {
  const file = join(ROOT, path);
  const tmp = join(ROOT, "state", `incoming-${process.pid}`);
  writeFileSync(tmp, bytes);
  try {
    if (process.platform !== "win32") chmodSync(tmp, mode === "100755" ? 0o755 : 0o644);
    mkdirSync(dirname(file), { recursive: true });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function apply(before: Tree, after: Tree, m: Machine): Promise<number> {
  const unwritable = { ...m.unwritable };
  const remember = () => writeMachine({ ...m, unwritable });
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((path) => isShared(path) && !same(before.get(path), after.get(path)));
  const isCopy = (path: string) => path.startsWith(`${CONFLICTS}/`);
  const incoming = await Promise.all(
    changed.flatMap((path) => {
      const e = after.get(path);
      return e ? [{ path, e }] : [];
    }).map(async ({ path, e }) => ({ path, e, bytes: cannotWrite(path, e) ? null : await limited(() => blobOf(e)) })),
  );
  const held = new Map(before);
  const onDiskNow = (path: string) => (unwritable[path] && same(unwritable[path], held.get(path)) ? unwritable[path].over : (held.get(path)?.blob ?? null));
  const check = async (path: string) => {
    if (!(await isUntouched(path, onDiskNow(path)))) throw new Error(tr(`มีไฟล์ถูกแก้ระหว่าง sync จะลองใหม่รอบหน้า (${path})`, `a file was edited during the sync, so the next sync tries again (${path})`));
  };
  const place = async ({ path, e, bytes }: (typeof incoming)[number]) => {
    const over = onDiskNow(path);
    if (bytes && !isFolderInUse(path)) {
      await check(path);
      try {
        writeFile(path, e.mode, bytes);
        delete unwritable[path];
        return;
      } catch (why) {
        if (over !== null || !isBadName(path, why)) throw why;
      }
    }
    unwritable[path] = { ...e, over };
    remember();
  };
  for (const file of incoming.filter(({ path }) => isCopy(path))) await place(file);
  const respelled = new Map(incoming.filter(({ path, bytes }) => bytes && !before.has(path)).map(({ path }) => [fold(path), path]));
  for (const path of changed.filter((p) => !after.has(p))) {
    const to = respelled.get(fold(path));
    const e = before.get(path);
    if (unwritable[path] && isFolderInUse(path)) {
      delete unwritable[path];
      remember();
      continue;
    }
    if (e?.mode !== "160000") await check(path);
    if (to && e && !unwritable[path]) {
      mkdirSync(dirname(join(ROOT, to)), { recursive: true });
      renameSync(join(ROOT, path), join(ROOT, to));
      held.set(to, e);
      removeEmptyFolders(path);
    } else if (e?.mode !== "160000") removeFile(path);
    if (unwritable[path]) {
      delete unwritable[path];
      remember();
    }
  }
  for (const file of incoming.filter(({ path }) => !isCopy(path))) await place(file);
  remember();
  return changed.filter((path) => !isCopy(path)).length;
}

export const UNNAMED = /^daily \d{4}-\d{2}-\d{2}$/;

async function commit(tree: Tree, parents: string[], message = `daily ${new Date().toLocaleDateString("sv-SE")}`): Promise<string> {
  return (await must("commit", ["commit-tree", await writeTree(tree), ...parents.flatMap((p) => ["-p", p]), "-m", message], { env: await identity() })).text.trim();
}

const moveRef = (to: string, from: string | null) => must(tr("update-ref (backup อื่นกำลังรันอยู่?)", "update-ref (is another backup running?)"), ["update-ref", BACKUP_REF, to, from ?? NO_PARENT]);

function separateJournals(theirs: Tree, disk: Tree, m: Machine) {
  for (const [path, e] of disk) {
    const date = path.match(/^journal\/(\d{4}-\d{2}-\d{2})\.md$/)?.[1];
    const target = join(ROOT, "journal", `${date}@${m.id}.md`);
    if (date && !same(e, theirs.get(path)) && !existsSync(target)) renameSync(join(ROOT, path), target);
  }
}

const hasSharedPast = async (a: string | null, b: string) => a !== null && (await git(["merge-base", a, b])).ok;

async function knownMachine(): Promise<Machine> {
  const m = readMachine();
  if (m) return m;
  if (hasMachines(await readTree(await revision(BACKUP_REF)))) throw new Error(tr("ไม่รู้ว่าเครื่องนี้เป็นเครื่องไหน (profile/machine.json หาย): รัน bun twin.ts machines join <url ของ repo สำรอง> อีกครั้ง โดยเติม --main ถ้าเครื่องนี้เป็นเครื่องหลัก", "cannot tell which computer this is (profile/machine.json is missing): run bun twin.ts machines join <url of the backup repo> again, with --main if this is the main computer"));
  return newMachine(true, null);
}

export async function fetchBackup(): Promise<{ state: "ok" | "empty" } | { state: "failed"; why: string }> {
  const r = await git(["fetch", "-q", "--no-tags", BACKUP_REMOTE, `+${REMOTE_BRANCH}:${TRACKING_REF}`], { timeout: NETWORK_MS });
  if (r.ok) return { state: "ok" };
  return /couldn't find remote ref/i.test(r.why) ? { state: "empty" } : { state: "failed", why: r.why };
}

export type Snapshot = { line: string; offsite: "pushed" | "failed" | "none" };
type Round = { isChanged: boolean; received: number; conflicts: string[] };

async function save(m: Machine, isShared: boolean, reason?: string): Promise<{ head: string; tree: Tree; isChanged: boolean }> {
  const parent = await revision(BACKUP_REF);
  const last = await readTree(parent);
  const tree = await onDisk(m, last, isShared || m.joinedAt !== null || hasMachines(last));
  if (!reason && parent && sameTree(tree, last)) return { head: parent, tree, isChanged: false };
  const head = await commit(tree, parent ? [parent] : [], reason);
  await moveRef(head, parent);
  return { head, tree, isChanged: true };
}

export type SaveHere = (reason?: string) => Promise<string>;
export const withSave = <T>(work: (saveHere: SaveHere) => Promise<T>, waitMs?: number): Promise<T> =>
  locked(() => work(async (reason) => (await save(await knownMachine(), (await backupRemote()) !== null, reason)).head), waitMs);

const notJoined = () =>
  tr(
    "ข้อมูลใน repo สำรองมาจากเครื่องอื่นที่ยังไม่ได้เชื่อมกับเครื่องนี้ จึงเก็บไว้ในเครื่องอย่างเดียว · เชื่อมด้วย bun twin.ts machines join <url> (เติม --main ถ้าเครื่องนี้มาแทนเครื่องเดิม)",
    "the backup repo holds the data of another computer that this one is not joined to, so this computer's data stays here · join with bun twin.ts machines join <url> (add --main if this computer replaces the old one)",
  );

async function receive(remote: string): Promise<Round | "stranger"> {
  let m = await knownMachine();
  const isRelated = await hasSharedPast(await revision(BACKUP_REF), remote);
  if (!isRelated && !m.isJoining) return "stranger";
  const theirs = await readTree(remote);
  const mark = theirs.get(MAIN_MARK);
  if (m.isMain && !m.isJoining && mark && new TextDecoder().decode(await blobOf(mark)) !== m.id) m = { ...m, isMain: false, joinedAt: new Date().toISOString() };
  writeMachine(m);
  if (!isRelated && !m.isMain) separateJournals(theirs, await onDisk(m, new Map(), true), m);
  const saved = await save(m, hasMachines(theirs));
  if ((await git(["merge-base", "--is-ancestor", remote, saved.head])).ok) return { isChanged: saved.isChanged, received: 0, conflicts: [] };
  const base = (await git(["merge-base", saved.head, remote])).text.trim() || null;
  const isBlank = !readProfile()?.onboarded;
  const { tree, conflicts } = await merge(await readTree(base), saved.tree, theirs, m, isRelated ? null : { isBlank, profileWinner: m.isMain && !isBlank ? "ours" : "theirs" });
  const isNothingLost = !isRelated || base === saved.head;
  const next = isNothingLost && sameTree(tree, theirs) ? remote : await commit(tree, [saved.head, remote]);
  const received = await apply(saved.tree, tree, m);
  await moveRef(next, saved.head);
  return { isChanged: saved.isChanged, received, conflicts };
}

export const REJECTED = /rejected|non-fast-forward|fetch first|cannot lock ref|failed to update ref/i;

export async function locked<T>(work: () => Promise<T>, waitMs = LOCK_WAIT_MS, lock = LOCK): Promise<T> {
  mkdirSync(join(ROOT, "state"), { recursive: true });
  const isHeld = () => {
    const stat = statSync(lock, { throwIfNoEntry: false });
    if (!stat) return false;
    if (Date.now() - stat.mtimeMs > LOCK_STALE_MS) return false;
    const pid = Number(readFileSync(lock, "utf8"));
    if (!pid) return Date.now() - stat.mtimeMs < 5_000;
    try {
      process.kill(pid, 0);
      return true;
    } catch (e) {
      return e instanceof Error && "code" in e && e.code === "EPERM";
    }
  };
  for (const until = Date.now() + waitMs; ; await Bun.sleep(250)) {
    try {
      writeFileSync(lock, String(process.pid), { flag: "wx" });
      break;
    } catch (e) {
      if (!(e instanceof Error && "code" in e && e.code === "EEXIST")) throw e;
    }
    if (Date.now() > until) throw new Error(tr("sync อีกรอบกำลังทำงานอยู่ ลองใหม่อีกครั้ง", "another sync is running, try again"));
    try {
      if (!isHeld()) rmSync(lock, { force: true });
    } catch {}
  }
  const isOurs = () => existsSync(lock) && readFileSync(lock, "utf8") === String(process.pid);
  const beat = setInterval(() => isOurs() && utimesSync(lock, new Date(), new Date()), LOCK_BEAT_MS);
  try {
    return await work();
  } finally {
    clearInterval(beat);
    if (isOurs()) rmSync(lock, { force: true });
  }
}

export const snapshot = (): Promise<Snapshot> => locked(syncNow).catch((e: unknown) => ({ line: e instanceof Error ? e.message : String(e), offsite: "failed" }));

async function syncNow(): Promise<Snapshot> {
  const total: Round = { isChanged: false, received: 0, conflicts: [] };
  const status = () =>
    [
      total.isChanged ? tr("บันทึก snapshot ใหม่", "saved a new snapshot") : tr("ไม่มีอะไรเปลี่ยน", "nothing changed"),
      ...(total.received ? [tr(`รับจากเครื่องอื่น ${total.received} ไฟล์`, `${total.received} file${total.received === 1 ? "" : "s"} from other computers`)] : []),
      ...(total.conflicts.length ? [tr(`แก้ชนกัน ${total.conflicts.length} ไฟล์ (${CONFLICTS}/)`, `${total.conflicts.length} file${total.conflicts.length === 1 ? "" : "s"} changed on both sides (${CONFLICTS}/)`)] : []),
    ].join(" · ");
  const failed = (why: string): Snapshot => ({ line: why, offsite: "failed" });
  try {
    if (!PATHS.some((p) => existsSync(join(ROOT, p)))) return { line: tr("ยังไม่มีอะไรให้ backup", "nothing to back up yet"), offsite: "none" };
    if (!(await backupRemote())) {
      total.isChanged = (await save(await knownMachine(), false)).isChanged;
      return { line: tr(`${status()} · ไม่มี remote "${BACKUP_REMOTE}" (git remote add ${BACKUP_REMOTE} <private repo>) ${KEPT_HERE.th}`, `${status()} · there is no remote "${BACKUP_REMOTE}" (git remote add ${BACKUP_REMOTE} <private repo>), ${KEPT_HERE.en}`), offsite: "none" };
    }
    for (let round = 1; ; round++) {
      const fetched = await fetchBackup();
      const remote = fetched.state === "ok" ? await revision(TRACKING_REF) : null;
      const got = remote ? await receive(remote) : null;
      const done: Round = got && got !== "stranger" ? got : { isChanged: (await save(await knownMachine(), false)).isChanged, received: 0, conflicts: [] };
      total.isChanged ||= done.isChanged;
      total.received += done.received;
      total.conflicts.push(...done.conflicts);
      if (fetched.state === "failed") return failed(tr(`${status()} · push ${BACKUP_REMOTE} twin-backup ล้ม: ${fetched.why}`, `${status()} · push ${BACKUP_REMOTE} twin-backup failed: ${fetched.why}`));
      if (got === "stranger") return failed(`${status()} · ${notJoined()}`);
      const push = await git(["push", "--porcelain", BACKUP_REMOTE, `${BACKUP_REF}:${REMOTE_BRANCH}`], { timeout: NETWORK_MS });
      const joined = push.ok ? readMachine() : null;
      if (joined?.isJoining) writeMachine({ ...joined, isJoining: false });
      if (push.ok) return { line: `${status()} · ${PUSHED}`, offsite: "pushed" };
      if (round === ROUNDS || !REJECTED.test(push.text + push.why)) return failed(tr(`${status()} · push ${BACKUP_REMOTE} twin-backup ล้ม: ${push.why}`, `${status()} · push ${BACKUP_REMOTE} twin-backup failed: ${push.why}`));
    }
  } catch (e) {
    return failed(e instanceof Error ? e.message : String(e));
  }
}

export function conflictFiles(): string[] {
  const dir = join(ROOT, CONFLICTS);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => join(f.parentPath, f.name).slice(dir.length + 1).replaceAll("\\", "/"))
    .sort();
}

const LedgerDay = z.looseObject({ date: z.string() });
type LedgerDay = z.infer<typeof LedgerDay>;

const keyOf = (x: unknown) => (typeof x === "object" && x !== null && "id" in x ? String(x.id) : JSON.stringify(x));

function joinDays(a: LedgerDay, b: LedgerDay): LedgerDay {
  const day: LedgerDay = { ...a };
  for (const [key, value] of Object.entries(b)) {
    const mine = day[key];
    if (typeof mine === "number" && typeof value === "number") day[key] = Math.max(mine, value);
    else if (Array.isArray(mine) && Array.isArray(value)) day[key] = [...new Map([...value, ...mine].map((x: unknown) => [keyOf(x), x])).values()];
    else day[key] = mine ?? value;
  }
  return day;
}

async function adoptLedger(e: Entry) {
  const file = join(ROOT, LEDGER);
  const lines = (text: string) => text.split("\n").filter(Boolean).map((line) => LedgerDay.parse(JSON.parse(line)));
  const days = new Map((existsSync(file) ? lines(readFileSync(file, "utf8")) : []).map((d) => [d.date, d]));
  for (const d of lines(new TextDecoder().decode(await blobOf(e)))) days.set(d.date, joinDays(days.get(d.date) ?? d, d));
  writeFile(LEDGER, "100644", new TextEncoder().encode([...days].sort(([a], [b]) => a.localeCompare(b)).map(([, d]) => `${JSON.stringify(d)}\n`).join("")));
}

export const joinBackup = (url: string, isMain: boolean) =>
  locked(async (): Promise<{ snapshot: Snapshot; mainProfile: unknown }> => {
    const current = await backupRemote();
    if (current && current !== url) throw new Error(tr(`เครื่องนี้สำรองไปที่ ${current} อยู่แล้ว ถ้าจะเปลี่ยน: git remote set-url backup ${url}`, `this computer already backs up to ${current}. To change it: git remote set-url backup ${url}`));
    if (!current) await must("remote add", ["remote", "add", "--", BACKUP_REMOTE, url]);
    const fetched = await fetchBackup();
    const remote = fetched.state === "ok" ? await revision(TRACKING_REF) : null;
    if (!remote) {
      if (!current) await git(["remote", "remove", BACKUP_REMOTE]);
      throw new Error(fetched.state === "failed" ? tr(`ดึงจาก ${url} ไม่ได้: ${fetched.why}`, `could not fetch from ${url}: ${fetched.why}`) : tr(`${url} ยังไม่มีข้อมูลของ twin: ให้เครื่องแรกสำรองขึ้นไปก่อน (bun twin.ts machines)`, `${url} has no twin data yet: back up the first computer to it first (bun twin.ts machines)`));
    }
    const theirs = await readTree(remote);
    const main = theirs.get("profile/twin.json");
    const mainProfile: unknown = main ? JSON.parse(new TextDecoder().decode(await blobOf(main))) : null;
    const m = readMachine();
    const isNew = !(await hasSharedPast(await revision(BACKUP_REF), remote)) || (!m && hasMachines(theirs));
    if (isNew || (isMain && m && !m.isMain)) {
      const ledger = theirs.get(LEDGER);
      if (isMain && ledger) await adoptLedger(ledger);
      const isResuming = m?.isJoining && m.isMain === isMain;
      if (!isResuming) writeMachine({ ...newMachine(isMain, new Date()), ...(m && !isNew ? { id: m.id, unwritable: m.unwritable } : {}), isJoining: true });
    }
    return { snapshot: await syncNow(), mainProfile };
  });

export async function otherMachines(): Promise<string[]> {
  const m = readMachine();
  const ids = [...(await readTree(await revision(BACKUP_REF))).keys()].flatMap((path) => (path.startsWith(MACHINES) && path !== MAIN_MARK ? [path.split("/")[1]!] : []));
  return [...new Set(ids)].filter((id) => id !== m?.id);
}

export function logBackup({ line }: Snapshot) {
  mkdirSync(join(ROOT, "state"), { recursive: true });
  appendFileSync(BACKUP_LOG, `${new Date().toLocaleString("sv-SE")} ${line}\n`);
}

export function lastBackup(): { pushedAt: number | null; isPushed: boolean; isKeptHere: boolean; line: string } | null {
  if (!existsSync(BACKUP_LOG)) return null;
  const entries = readFileSync(BACKUP_LOG, "utf8")
    .split("\n")
    .flatMap((l) => {
      const [, at = "", line = ""] = l.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) (.+)$/) ?? [];
      return line ? [{ at: Date.parse(at.replace(" ", "T")), line }] : [];
    });
  const last = entries.at(-1);
  return last ? { pushedAt: entries.findLast((e) => e.line.endsWith(PUSHED))?.at ?? null, isPushed: last.line.endsWith(PUSHED), isKeptHere: Object.values(KEPT_HERE).some((words) => last.line.endsWith(words)), line: last.line } : null;
}

export async function backupOnlyBytes(): Promise<number> {
  const objects = await git(["rev-list", "--objects", BACKUP_REF, "--not", "--branches", "--tags", "--remotes=origin"]);
  if (!objects.ok) return 0;
  const out = await git(["cat-file", "--batch-check=%(objectsize:disk) %(rest)"], { stdin: objects.bytes });
  return out.ok ? out.text.split("\n").reduce((sum, l) => sum + (Number(l.split(" ")[0]) || 0), 0) : 0;
}
