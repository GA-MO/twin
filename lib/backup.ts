import { appendFileSync, chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { journalName, MACHINE_REL, type Machine, newMachine, readMachine, writeMachine } from "./machine.ts";
import { readProfile, ROOT } from "./profile.ts";

export const BACKUP_REF = "refs/twin/backup";
export const BACKUP_REMOTE = "backup";
const REMOTE_BRANCH = "refs/heads/twin-backup";
const TRACKING_REF = `refs/remotes/${BACKUP_REMOTE}/twin-backup`;
const SHARED = ["journal", "notes", "profile"];
const LEDGER = "state/audit/ledger.jsonl";
const OWN = ["profile/twin.json", LEDGER];
const PATHS = [...SHARED, LEDGER];
const MACHINES = "machines/";
const CONFLICTS = "profile/conflicts";
const PUSHED = `push ${BACKUP_REMOTE} twin-backup ok`;
const KEPT_HERE = "จึงเก็บไว้ในเครื่อง";
export const BACKUP_LOG = join(ROOT, "state", "backup.log");
const NO_PARENT = "0".repeat(40);
const NETWORK_MS = 5 * 60_000;
const ROUNDS = 3;
const MEDIA = ["png", "jpg", "jpeg", "gif", "webp", "avif", "heic", "heif", "bmp", "tif", "tiff", "psd", "mp4", "m4v", "mov", "webm", "mkv"];
const SKIPPED = [`:(exclude)${MACHINE_REL}`, ":(exclude)profile/imports", ":(exclude,glob)profile/**/conversations.json", ":(exclude,glob)profile/**/*.zip", ...MEDIA.map((ext) => `:(exclude,glob,icase)notes/**/*.${ext}`)];

type GitOptions = { env?: Record<string, string>; stdin?: string | Uint8Array<ArrayBuffer>; timeout?: number };
type GitResult = { ok: boolean; code: number; bytes: Uint8Array<ArrayBuffer>; text: string; why: string };

async function git(args: string[], { env, stdin, timeout }: GitOptions = {}): Promise<GitResult> {
  const p = Bun.spawn(["git", "-C", ROOT, "-c", "core.autocrlf=false", "-c", "core.longpaths=true", ...args], {
    env: { ...process.env, LC_ALL: "C", GIT_TERMINAL_PROMPT: "0", ...env },
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]),
    stdout: "pipe",
    stderr: "pipe",
    ...(timeout ? { timeout } : {}),
  });
  const [bytes, err, code] = await Promise.all([new Response(p.stdout).bytes(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, code, bytes, text: new TextDecoder().decode(bytes), why: err.trim().split("\n")[0] || `git ${args[0]} exit ${code}` };
}

async function must(what: string, args: string[], options?: GitOptions): Promise<GitResult> {
  const r = await git(args, options);
  if (!r.ok) throw new Error(`${what} ล้ม: ${r.why}`);
  return r;
}

const revision = async (ref: string) => (await git(["rev-parse", "-q", "--verify", ref])).text.trim() || null;

async function identity(): Promise<Record<string, string>> {
  return (await git(["var", "GIT_COMMITTER_IDENT"])).ok ? {} : { GIT_AUTHOR_NAME: "twin", GIT_AUTHOR_EMAIL: "twin@localhost", GIT_COMMITTER_NAME: "twin", GIT_COMMITTER_EMAIL: "twin@localhost" };
}

export async function backupRemote(): Promise<string | null> {
  const remote = await git(["remote", "get-url", BACKUP_REMOTE]);
  return remote.ok ? remote.text.trim() : null;
}

type Entry = { mode: string; blob: string };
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
    await must("update-index", ["update-index", "-z", "--index-info"], { env, stdin: [...tree].map(([path, e]) => `${e.mode} ${e.blob}\t${path}\0`).join("") });
    return (await must("write-tree", ["write-tree"], { env })).text.trim();
  });

const ownPath = (path: string, m: Machine) => (m.isMain ? path : `${MACHINES}${m.id}/${path}`);
const isOthers = (path: string, m: Machine) => (path.startsWith(MACHINES) ? m.isMain || !path.startsWith(`${MACHINES}${m.id}/`) : !m.isMain && OWN.includes(path));
const isShared = (path: string) => SHARED.some((dir) => path.startsWith(`${dir}/`)) && !OWN.includes(path) && path !== MACHINE_REL;

async function onDisk(m: Machine, parent: Tree): Promise<Tree> {
  const paths = PATHS.filter((p) => existsSync(join(ROOT, p)));
  const tree: Tree = new Map([...parent].filter(([path]) => isOthers(path, m)));
  for (const [path, e] of Object.entries(m.unwritable)) if (!existsSync(join(ROOT, path))) tree.set(path, e);
  if (!paths.length) return tree;
  const listed = await withIndex(async (env) => {
    await must("add", ["add", "-f", "--", ...paths, ...SKIPPED], { env });
    return (await must("ls-files", ["ls-files", "-s", "-z"], { env })).text;
  });
  for (const line of listed.split("\0").filter(Boolean)) {
    const at = line.indexOf("\t");
    const [mode = "", blob = ""] = line.slice(0, at).split(" ");
    const file = line.slice(at + 1);
    const path = OWN.includes(file) ? ownPath(file, m) : file;
    tree.set(path, { mode: process.platform === "win32" ? (parent.get(path)?.mode ?? mode) : mode, blob });
  }
  return tree;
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

async function mergeText(path: string, base: Entry | undefined, ours: Entry, theirs: Entry): Promise<Entry | null> {
  const mode = same(base, { ...theirs, blob: base?.blob ?? "" }) ? ours.mode : theirs.mode;
  if (ours.blob === theirs.blob) return { mode, blob: ours.blob };
  if (![ours, theirs].every((e) => e.mode.startsWith("100"))) return null;
  const files = ["ours", "base", "theirs"].map((side) => join(ROOT, "state", `merge-${process.pid}.${side}`));
  try {
    const sides = [await blobOf(ours), base?.mode.startsWith("100") ? await blobOf(base) : new Uint8Array(), await blobOf(theirs)];
    files.forEach((file, i) => writeFileSync(file, sides[i]!));
    const merged = await git(["merge-file", "-p", ...files]);
    if (!merged.ok || (path.endsWith(".json") && !isJson(merged.bytes))) return null;
    return { mode, blob: (await must("hash-object", ["hash-object", "-w", "--stdin"], { stdin: merged.bytes })).text.trim() };
  } finally {
    for (const file of files) rmSync(file, { force: true });
  }
}

type Merged = { tree: Tree; conflicts: string[] };

async function merge(base: Tree, ours: Tree, theirs: Tree, m: Machine, isBlankProfile: boolean): Promise<Merged> {
  const tree: Tree = new Map();
  const conflicts: string[] = [];
  const own = new Set(OWN.map((path) => ownPath(path, m)));
  for (const path of new Set([...ours.keys(), ...theirs.keys()])) {
    const [b, o, t] = [base.get(path), ours.get(path), theirs.get(path)];
    const pick = async (): Promise<Entry | undefined> => {
      if (own.has(path)) return o;
      if (isOthers(path, m)) return t;
      if (same(o, t) || same(t, b)) return o;
      if (same(o, b)) return t;
      if (!o || !t) return o ?? t;
      const both = await mergeText(path, b, o, t);
      if (both) return both;
      if (isBlankProfile && path.startsWith("profile/")) return t;
      tree.set(`${CONFLICTS}/${path}.${o.blob.slice(0, 7)}`, o);
      conflicts.push(path);
      return t;
    };
    const entry = await pick();
    if (entry) tree.set(path, entry);
  }
  return { tree, conflicts };
}

const WINDOWS_CANNOT = /[<>:"|?*\\\u0000-\u001f]|[. ](?:\/|$)|(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|\/|$)/i;
const cannotWrite = (path: string, e: Entry) => !e.mode.startsWith("100") || (process.platform === "win32" && WINDOWS_CANNOT.test(path));

function removeFile(path: string) {
  rmSync(join(ROOT, path), { force: true });
  for (let dir = dirname(path); dir.includes("/"); dir = dirname(dir)) {
    if (!existsSync(join(ROOT, dir))) continue;
    if (readdirSync(join(ROOT, dir)).length) return;
    rmdirSync(join(ROOT, dir));
  }
}

async function writeFile(path: string, e: Entry) {
  const file = join(ROOT, path);
  const tmp = join(ROOT, "state", `incoming-${process.pid}`);
  writeFileSync(tmp, await blobOf(e));
  try {
    if (process.platform !== "win32") chmodSync(tmp, e.mode === "100755" ? 0o755 : 0o644);
    mkdirSync(dirname(file), { recursive: true });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function apply(before: Tree, after: Tree, m: Machine): Promise<{ machine: Machine; received: number }> {
  const unwritable = { ...m.unwritable };
  const changed = [...new Set([...before.keys(), ...after.keys()])].filter((path) => isShared(path) && !same(before.get(path), after.get(path)));
  for (const path of changed) {
    const e = after.get(path);
    delete unwritable[path];
    if (!e) removeFile(path);
    else if (cannotWrite(path, e)) unwritable[path] = e;
    else
      try {
        await writeFile(path, e);
      } catch (why) {
        if (existsSync(join(ROOT, path))) throw why;
        unwritable[path] = e;
      }
  }
  return { machine: { ...m, unwritable }, received: changed.filter((path) => !path.startsWith(`${CONFLICTS}/`)).length };
}

async function commit(tree: Tree, parents: string[]): Promise<string> {
  const message = `daily ${new Date().toLocaleDateString("sv-SE")}`;
  return (await must("commit", ["commit-tree", await writeTree(tree), ...parents.flatMap((p) => ["-p", p]), "-m", message], { env: await identity() })).text.trim();
}

const moveRef = (to: string, from: string | null) => must("update-ref (backup อื่นกำลังรันอยู่?)", ["update-ref", BACKUP_REF, to, from ?? NO_PARENT]);

function separateJournals(theirs: Tree, disk: Tree, m: Machine) {
  for (const [path, e] of disk) {
    const date = path.match(/^journal\/(\d{4}-\d{2}-\d{2})\.md$/)?.[1];
    if (date && !same(e, theirs.get(path))) renameSync(join(ROOT, path), join(ROOT, "journal", journalName(date, m)));
  }
}

export async function fetchBackup(): Promise<{ state: "ok" | "empty" } | { state: "failed"; why: string }> {
  const r = await git(["fetch", "-q", "--no-tags", BACKUP_REMOTE, `+${REMOTE_BRANCH}:${TRACKING_REF}`], { timeout: NETWORK_MS });
  if (r.ok) return { state: "ok" };
  return /couldn't find remote ref/i.test(r.why) ? { state: "empty" } : { state: "failed", why: r.why };
}

export type Snapshot = { line: string; offsite: "pushed" | "failed" | "none" };
type Round = { isChanged: boolean; received: number; conflicts: string[] };

async function save(m: Machine): Promise<{ head: string; tree: Tree; isChanged: boolean }> {
  const parent = await revision(BACKUP_REF);
  const last = await readTree(parent);
  const tree = await onDisk(m, last);
  if (parent && sameTree(tree, last)) return { head: parent, tree, isChanged: false };
  const head = await commit(tree, parent ? [parent] : []);
  await moveRef(head, parent);
  return { head, tree, isChanged: true };
}

async function receive(remote: string): Promise<Round> {
  const local = await revision(BACKUP_REF);
  const isStranger = !local || !(await git(["merge-base", local, remote])).ok;
  let m = readMachine() ?? newMachine(true, null);
  const theirs = await readTree(remote);
  if (isStranger && !m.joinedAt) m = { ...m, isMain: false, joinedAt: new Date().toISOString() };
  writeMachine(m);
  if (isStranger && !m.isMain) separateJournals(theirs, await onDisk(m, new Map()), m);
  const saved = await save(m);
  if ((await git(["merge-base", "--is-ancestor", remote, saved.head])).ok) return { isChanged: saved.isChanged, received: 0, conflicts: [] };
  const base = (await git(["merge-base", saved.head, remote])).text.trim() || null;
  const isBlankProfile = isStranger && !readProfile()?.onboarded;
  const { tree, conflicts } = await merge(await readTree(base), saved.tree, theirs, m, isBlankProfile);
  if (!sameTree(await onDisk(m, await readTree(saved.head)), saved.tree)) throw new Error("มีไฟล์ถูกแก้ระหว่าง sync จะลองใหม่รอบหน้า");
  const applied = await apply(saved.tree, tree, m);
  writeMachine(applied.machine);
  await moveRef(sameTree(tree, theirs) ? remote : await commit(tree, [saved.head, remote]), saved.head);
  return { isChanged: saved.isChanged, received: applied.received, conflicts };
}

const REJECTED = /rejected|non-fast-forward|fetch first|cannot lock ref|failed to update ref/i;

export async function snapshot(): Promise<Snapshot> {
  const total: Round = { isChanged: false, received: 0, conflicts: [] };
  const status = () =>
    [
      total.isChanged ? "บันทึก snapshot ใหม่" : "ไม่มีอะไรเปลี่ยน",
      ...(total.received ? [`รับจากเครื่องอื่น ${total.received} ไฟล์`] : []),
      ...(total.conflicts.length ? [`แก้ชนกัน ${total.conflicts.length} ไฟล์ (${CONFLICTS}/)`] : []),
    ].join(" · ");
  const failed = (why: string): Snapshot => ({ line: why, offsite: "failed" });
  try {
    if (!PATHS.some((p) => existsSync(join(ROOT, p)))) return { line: "ยังไม่มีอะไรให้ backup", offsite: "none" };
    if (!(await backupRemote())) {
      total.isChanged = (await save(readMachine() ?? newMachine(true, null))).isChanged;
      return { line: `${status()} · ไม่มี remote "${BACKUP_REMOTE}" (git remote add ${BACKUP_REMOTE} <private repo>) ${KEPT_HERE}`, offsite: "none" };
    }
    for (let round = 1; ; round++) {
      const fetched = await fetchBackup();
      const remote = fetched.state === "ok" ? await revision(TRACKING_REF) : null;
      const done: Round = remote ? await receive(remote) : { isChanged: (await save(readMachine() ?? newMachine(true, null))).isChanged, received: 0, conflicts: [] };
      total.isChanged ||= done.isChanged;
      total.received += done.received;
      total.conflicts.push(...done.conflicts);
      if (fetched.state === "failed") return failed(`${status()} · push ${BACKUP_REMOTE} twin-backup ล้ม: ${fetched.why}`);
      const push = await git(["push", "--porcelain", BACKUP_REMOTE, `${BACKUP_REF}:${REMOTE_BRANCH}`], { timeout: NETWORK_MS });
      if (push.ok) return { line: `${status()} · ${PUSHED}`, offsite: "pushed" };
      if (round === ROUNDS || !REJECTED.test(push.text + push.why)) return failed(`${status()} · push ${BACKUP_REMOTE} twin-backup ล้ม: ${push.why}`);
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

export async function joinBackup(url: string, isMain: boolean): Promise<{ snapshot: Snapshot; mainProfile: unknown }> {
  const current = await backupRemote();
  if (current && current !== url) throw new Error(`เครื่องนี้สำรองไปที่ ${current} อยู่แล้ว ถ้าจะเปลี่ยน: git remote set-url backup ${url}`);
  if (!current) await must("remote add", ["remote", "add", "--", BACKUP_REMOTE, url]);
  const fetched = await fetchBackup();
  const remote = fetched.state === "ok" ? await revision(TRACKING_REF) : null;
  if (!remote) {
    if (!current) await git(["remote", "remove", BACKUP_REMOTE]);
    throw new Error(fetched.state === "failed" ? `ดึงจาก ${url} ไม่ได้: ${fetched.why}` : `${url} ยังไม่มีข้อมูลของ twin: ให้เครื่องแรกสำรองขึ้นไปก่อน (bun twin.ts machines)`);
  }
  const theirs = await readTree(remote);
  const main = theirs.get("profile/twin.json");
  const mainProfile: unknown = main ? JSON.parse(new TextDecoder().decode(await blobOf(main))) : null;
  const local = await revision(BACKUP_REF);
  if (!local || !(await git(["merge-base", local, remote])).ok) {
    writeMachine(newMachine(isMain, new Date()));
    const ledger = theirs.get(LEDGER);
    if (isMain && ledger && !existsSync(join(ROOT, LEDGER))) await writeFile(LEDGER, ledger);
  }
  return { snapshot: await snapshot(), mainProfile };
}

export async function otherMachines(): Promise<string[]> {
  const m = readMachine();
  const ids = [...(await readTree(await revision(BACKUP_REF))).keys()].flatMap((path) => (path.startsWith(MACHINES) ? [path.split("/")[1]!] : []));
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
  return last ? { pushedAt: entries.findLast((e) => e.line.endsWith(PUSHED))?.at ?? null, isPushed: last.line.endsWith(PUSHED), isKeptHere: last.line.endsWith(KEPT_HERE), line: last.line } : null;
}

export async function backupOnlyBytes(): Promise<number> {
  const objects = await git(["rev-list", "--objects", BACKUP_REF, "--not", "--branches", "--tags", "--remotes=origin"]);
  if (!objects.ok) return 0;
  const out = await git(["cat-file", "--batch-check=%(objectsize:disk) %(rest)"], { stdin: objects.bytes });
  return out.ok ? out.text.split("\n").reduce((sum, l) => sum + (Number(l.split(" ")[0]) || 0), 0) : 0;
}
