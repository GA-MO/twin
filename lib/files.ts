import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, writeFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import { z } from "zod";
import { BACKUP_REMOTE, backupRemote, git, identity, locked, MEDIA, must, NETWORK_MS, REJECTED, removeEmptyFolders, ROUNDS, WINDOWS_CANNOT } from "./backup.ts";
import { tr } from "./lang.ts";
import { readMachine } from "./machine.ts";
import { ROOT } from "./profile.ts";

const FILES_REF = "refs/twin/files";
const FILES_BRANCH = "refs/heads/twin-files";
const INDEX_FILE = "index.json";
const STATE_FILE = join(ROOT, "state", "files.json");
const WORK = join(ROOT, "state", "files");
const LOCK = join(ROOT, "state", "files.lock");
const PACK_BYTES = 200 * 1024 ** 2;
const LARGEST_BYTES = 1.9 * 1024 ** 3;
const TRANSFER_MS = 60 * 60_000;
const OVERDUE_MS = 24 * 60 * 60_000;

const Sha = z.string().regex(/^[0-9a-f]{64}$/);
const isSafePath = (path: string) => path.startsWith("notes/") && !path.includes("\\") && path.split("/").every((part) => part !== "" && !part.startsWith("."));
const Index = z.object({
  version: z.literal(1),
  files: z.record(z.string().refine(isSafePath), Sha),
  stored: z.record(Sha, z.object({ size: z.int().nonnegative(), pack: z.string().regex(/^\d{4}-\d{2}\/[0-9a-f]{12}\.tar$/) })),
});
type Index = z.infer<typeof Index>;

const State = z.object({
  remote: z.string().nullable(),
  tip: z.string().nullable(),
  synced: z.record(z.string(), Sha),
  hashes: z.record(z.string(), z.object({ size: z.number(), mtimeMs: z.number(), sha: Sha })),
  refused: z.record(z.string(), Sha),
  failingSince: z.iso.datetime().nullable(),
  line: z.string(),
});
type State = z.infer<typeof State>;

const NOTHING: State = { remote: null, tip: null, synced: {}, hashes: {}, refused: {}, failingSince: null, line: "" };

function readState(): State {
  try {
    return State.parse(JSON.parse(readFileSync(STATE_FILE, "utf8")));
  } catch {
    return structuredClone(NOTHING);
  }
}

function writeState(state: State) {
  const tmp = `${STATE_FILE}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, STATE_FILE);
}

const onDisk = (path: string) => join(ROOT, path);
const extOf = (path: string) => extname(path).slice(1).toLowerCase();
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;

function filesIn(folder: string): string[] {
  return readdirSync(onDisk(folder), { withFileTypes: true }).flatMap((f) => {
    const path = `${folder}/${f.name}`;
    if (f.isDirectory()) return f.name === "node_modules" || !isSafePath(path) ? [] : filesIn(path);
    return f.isFile() && isSafePath(path) ? [path] : [];
  });
}

async function shaOf(file: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(file).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

async function hashed(path: string, state: State): Promise<string | null> {
  const stat = lstatSync(onDisk(path), { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  const known = state.hashes[path];
  if (known && known.size === stat.size && known.mtimeMs === stat.mtimeMs) return known.sha;
  const sha = await shaOf(onDisk(path));
  state.hashes[path] = { size: stat.size, mtimeMs: stat.mtimeMs, sha };
  return sha;
}

type Move = "settled" | "send" | "fetch" | "forget" | "delete" | "clash";

export function moveFor(here: string | null, there: string | null, synced: string | null): Move {
  if (here === there) return "settled";
  if (here === synced) return there ? "fetch" : "delete";
  if (there === synced) return here ? "send" : "forget";
  if (!here) return "fetch";
  return there ? "clash" : "send";
}

const repoOf = (url: string) => /^(?:https:\/\/(?:[^@/]+@)?|(?:ssh:\/\/)?git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/i.exec(url)?.[1] ?? null;

async function run(cmd: string[], cwd: string, timeout: number) {
  const p = Bun.spawn(cmd, { cwd, env: { ...process.env, COPYFILE_DISABLE: "1", GH_PROMPT_DISABLED: "1", GH_NO_UPDATE_NOTIFIER: "1", NO_COLOR: "1" }, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { ok: code === 0, out, why: err.trim().split("\n")[0] || `${cmd[0]} ${cmd[1]} exit ${code}` };
}

async function mustRun(cmd: string[], cwd: string, timeout = NETWORK_MS): Promise<string> {
  const r = await run(cmd, cwd, timeout);
  if (!r.ok) throw new Error(r.why);
  return r.out;
}

type Store = { put(pack: string, file: string): Promise<void>; get(pack: string, folder: string): Promise<string> };

async function openStore(slug: string): Promise<Store> {
  if (!Bun.which("gh")) throw new Error(tr("ต้องมีคำสั่ง gh: ติดตั้งจาก cli.github.com แล้วรัน gh auth login", "the gh command is needed: install it from cli.github.com, then run gh auth login"));
  const repo = `github.com/${slug}`;
  const seen = await run(["gh", "repo", "view", repo, "--json", "isPrivate"], ROOT, NETWORK_MS);
  if (!seen.ok) throw new Error(tr(`gh เปิด ${slug} ไม่ได้ (${seen.why}): รัน gh auth login ด้วยบัญชีที่เข้า repo นี้ได้`, `gh cannot open ${slug} (${seen.why}): run gh auth login with an account that can`));
  if (!z.object({ isPrivate: z.boolean() }).parse(JSON.parse(seen.out)).isPrivate) throw new Error(tr(`${slug} เป็น repo สาธารณะ จึงไม่ส่งรูปขึ้นไป`, `${slug} is a public repo, so no pictures are sent to it`));
  const split = (pack: string) => {
    const [month = "", name = ""] = pack.split("/");
    return { tag: `twin-files-${month}`, name };
  };
  return {
    async put(pack, file) {
      const { tag } = split(pack);
      const upload = () => run(["gh", "release", "upload", tag, file, "--repo", repo, "--clobber"], WORK, TRANSFER_MS);
      const first = await upload();
      if (first.ok) return;
      if (!/not found/i.test(first.why)) throw new Error(first.why);
      const made = await run(["gh", "release", "create", tag, "--repo", repo, "--latest=false", "--title", tag, "--notes", "Images and video from notes/, kept by twin. twin-files/index.json says which file is in which pack."], WORK, NETWORK_MS);
      const second = await upload();
      if (!second.ok) throw new Error(made.ok ? second.why : made.why);
    },
    async get(pack, folder) {
      const { tag, name } = split(pack);
      await mustRun(["gh", "release", "download", tag, "--repo", repo, "--pattern", name, "--dir", folder], WORK, TRANSFER_MS);
      return join(folder, name);
    },
  };
}

type Remote = { tip: string | null; index: Index };

async function fetchIndex(): Promise<Remote> {
  const r = await git(["fetch", "-q", "--no-tags", BACKUP_REMOTE, `+${FILES_BRANCH}:${FILES_REF}`], { timeout: NETWORK_MS });
  if (!r.ok && /couldn't find remote ref/i.test(r.err)) return { tip: null, index: { version: 1, files: {}, stored: {} } };
  if (!r.ok) throw new Error(r.why);
  const index = Index.safeParse(JSON.parse((await must("show", ["show", `${FILES_REF}:${INDEX_FILE}`])).text));
  if (!index.success) throw new Error(tr("อ่านรายการรูปในที่สำรองไม่ได้: อัปเดต twin ทุกเครื่องให้เป็นรุ่นเดียวกัน", "cannot read the list of pictures in the backup: update twin to the same version on every computer"));
  return { tip: (await must("rev-parse", ["rev-parse", FILES_REF])).text.trim(), index: index.data };
}

async function publish(change: (index: Index) => void): Promise<Remote> {
  for (let round = 1; ; round++) {
    const { tip, index } = await fetchIndex();
    change(index);
    const blob = (await must("hash-object", ["hash-object", "-w", "--stdin"], { stdin: `${JSON.stringify(index, null, 1)}\n` })).text.trim();
    const tree = (await must("mktree", ["mktree"], { stdin: `100644 blob ${blob}\t${INDEX_FILE}\n` })).text.trim();
    const commit = (await must("commit-tree", ["commit-tree", tree, ...(tip ? ["-p", tip] : []), "-m", "files"], { env: await identity() })).text.trim();
    const push = await git(["push", "--porcelain", BACKUP_REMOTE, `${commit}:${FILES_BRANCH}`], { timeout: NETWORK_MS });
    if (push.ok) return { tip: commit, index };
    if (round === ROUNDS || !REJECTED.test(push.text + push.why)) throw new Error(push.why);
  }
}

type Outgoing = { path: string; there: string | null };
type Packed = { name: string; file: string; files: { path: string; there: string | null; sha: string; size: number }[]; packed: Set<string> };

function batches(paths: Outgoing[]): Outgoing[][] {
  const all: Outgoing[][] = [];
  let room = 0;
  for (const p of paths) {
    const size = lstatSync(onDisk(p.path), { throwIfNoEntry: false })?.size ?? 0;
    if (!all.length || size > room) {
      all.push([]);
      room = PACK_BYTES;
    }
    all.at(-1)!.push(p);
    room -= size;
  }
  return all;
}

async function pack(batch: Outgoing[], index: Index): Promise<Packed> {
  const stage = join(WORK, "out");
  rmSync(stage, { recursive: true, force: true });
  mkdirSync(stage, { recursive: true });
  const files: Packed["files"] = [];
  const packed = new Set<string>();
  for (const { path, there } of batch) {
    const copy = join(stage, "copy");
    if (!lstatSync(onDisk(path), { throwIfNoEntry: false })?.isFile()) continue;
    copyFileSync(onDisk(path), copy, constants.COPYFILE_FICLONE);
    const sha = await shaOf(copy);
    files.push({ path, there, sha, size: Bun.file(copy).size });
    if (index.stored[sha] || packed.has(sha)) rmSync(copy);
    else renameSync(copy, join(stage, `${sha}.${extOf(path)}`));
    if (!index.stored[sha]) packed.add(sha);
  }
  const name = `${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}.tar`;
  const file = join(WORK, name.split("/")[1]!);
  if (packed.size) await mustRun(["tar", "-cf", `../${name.split("/")[1]}`, "."], stage, TRANSFER_MS);
  rmSync(stage, { recursive: true, force: true });
  return { name, file, files, packed };
}

const NOT_THIS_COMPUTER = ["ENAMETOOLONG", "EINVAL", "EILSEQ", "EISDIR", "ENOTDIR", "EEXIST"];

const codeOf = (e: unknown) => (e instanceof Error && "code" in e ? String(e.code) : "");

function place(path: string, from: string): boolean {
  if (process.platform === "win32" && WINDOWS_CANNOT.test(path)) return false;
  const tmp = join(WORK, "incoming");
  try {
    mkdirSync(dirname(onDisk(path)), { recursive: true });
    copyFileSync(from, tmp, constants.COPYFILE_FICLONE);
    renameSync(tmp, onDisk(path));
    return true;
  } catch (e) {
    if (NOT_THIS_COMPUTER.includes(codeOf(e))) return false;
    throw e;
  }
}

type Wanted = { path: string; sha: string; here: string | null };

async function fetchFiles(wanted: Wanted[], index: Index, store: Store, state: State, say: (line: string) => void): Promise<number> {
  const byPack = new Map<string, Wanted[]>();
  for (const w of wanted) {
    const kept = index.stored[w.sha];
    if (!kept) throw new Error(tr(`ที่สำรองไม่มีเนื้อไฟล์ของ ${w.path}`, `the backup does not hold the content of ${w.path}`));
    byPack.set(kept.pack, [...(byPack.get(kept.pack) ?? []), w]);
  }
  const bytes = wanted.reduce((sum, w) => sum + index.stored[w.sha]!.size, 0);
  const disk = statfsSync(ROOT);
  if (bytes + 3 * PACK_BYTES > disk.bavail * disk.bsize) throw new Error(tr(`ที่ว่างในเครื่องไม่พอรับรูปและวิดีโอ ${megabytes(bytes)}`, `not enough free disk space for ${megabytes(bytes)} of images and video`));
  let received = 0;
  for (const [name, files] of byPack) {
    const folder = join(WORK, "in");
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    const tar = await store.get(name, folder);
    await mustRun(["tar", "-xf", tar.slice(folder.length + 1)], folder, TRANSFER_MS);
    const inside = new Map(readdirSync(folder).map((f) => [f.slice(0, 64), join(folder, f)]));
    for (const { path, sha, here } of files) {
      const from = inside.get(sha);
      if (!from || (await shaOf(from)) !== sha) throw new Error(tr(`ไฟล์ที่ดึงมาไม่ตรงกับต้นฉบับ: ${path}`, `the downloaded file does not match the original: ${path}`));
      if ((await hashed(path, state)) !== here || !place(path, from)) {
        state.refused[path] = sha;
        continue;
      }
      await hashed(path, state);
      state.synced[path] = sha;
      received++;
    }
    rmSync(folder, { recursive: true, force: true });
    writeState(state);
    say(tr(`รับแล้ว ${received}/${wanted.length} ไฟล์`, `received ${received}/${wanted.length} files`));
  }
  return received;
}

const isKnownPast = async (tip: string | null, now: string | null) => tip !== null && now !== null && (await git(["merge-base", "--is-ancestor", tip, now])).ok;

function asideName(path: string, sha: string): string {
  const ext = extname(path);
  return `${path.slice(0, path.length - ext.length)}@${readMachine()?.id ?? "copy"}-${sha.slice(0, 8)}${ext}`;
}

type Tally = { sent: number; received: number; dropped: number; clashes: number; total: number; bytes: number; tooLarge: string[]; unreadable: string[]; refused: number };

async function exchange(remote: string, slug: string, state: State, say: (line: string) => void): Promise<Tally> {
  if (!existsSync(onDisk("notes")) && Object.keys(state.synced).length) throw new Error(tr("ไม่พบโฟลเดอร์ notes จึงไม่ sync รูป เพื่อไม่ให้เครื่องอื่นลบตาม", "the notes folder is missing, so no pictures were synced and the other computers keep theirs"));
  let { tip, index } = await fetchIndex();
  if (state.remote !== remote || !(await isKnownPast(state.tip, tip))) state.synced = {};
  Object.assign(state, { remote, tip });
  const present = new Set(existsSync(onDisk("notes")) ? filesIn("notes") : []);
  const paths = new Set([...[...present].filter((path) => MEDIA.includes(extOf(path))), ...Object.keys(index.files), ...Object.keys(state.synced)]);
  for (const path of Object.keys(state.hashes)) if (!present.has(path)) delete state.hashes[path];
  const tally: Tally = { sent: 0, received: 0, dropped: 0, clashes: 0, total: 0, bytes: 0, tooLarge: [], unreadable: [], refused: 0 };
  const send: Outgoing[] = [];
  const wanted: Wanted[] = [];
  const forget: { path: string; there: string }[] = [];
  for (const path of [...paths].sort()) {
    let here: string | null = null;
    try {
      if (present.has(path)) here = await hashed(path, state);
    } catch (e) {
      if (!["EACCES", "EPERM"].includes(codeOf(e))) throw e;
      tally.unreadable.push(path);
      continue;
    }
    const there = index.files[path] ?? null;
    const move = moveFor(here, there, state.synced[path] ?? null);
    if (move === "settled") {
      if (here) state.synced[path] = here;
      else delete state.synced[path];
    } else if (move === "send" && here && state.hashes[path]!.size > LARGEST_BYTES) tally.tooLarge.push(path);
    else if (move === "send") send.push({ path, there });
    else if (move === "forget" && there) forget.push({ path, there });
    else if (move === "fetch" && there && state.refused[path] !== there) wanted.push({ path, sha: there, here });
    else if (move === "delete") {
      rmSync(onDisk(path), { force: true });
      removeEmptyFolders(path);
      delete state.synced[path];
      tally.dropped++;
    } else if (move === "clash" && here && there) {
      const aside = asideName(path, here);
      renameSync(onDisk(path), onDisk(aside));
      send.push({ path: aside, there: null });
      wanted.push({ path, sha: there, here: null });
      tally.clashes++;
    }
  }
  writeState(state);
  const store = send.length || wanted.length ? await openStore(slug) : null;
  if (store && wanted.length) tally.received = await fetchFiles(wanted, index, store, state, say);
  const groups = store ? batches(send) : [];
  for (const batch of groups.length || !forget.length ? groups : [[]]) {
    const out = await pack(batch, index);
    if (store && out.packed.size) await store.put(out.name, out.file);
    rmSync(out.file, { force: true });
    ({ tip, index } = await publish((latest) => {
      for (const f of out.files) {
        if (out.packed.has(f.sha)) latest.stored[f.sha] ??= { size: f.size, pack: out.name };
        if ((latest.files[f.path] ?? null) === f.there) latest.files[f.path] = f.sha;
      }
      for (const f of forget) if (latest.files[f.path] === f.there) delete latest.files[f.path];
    }));
    for (const f of out.files) if (index.files[f.path] === f.sha) state.synced[f.path] = f.sha;
    for (const f of forget) if (!index.files[f.path]) delete state.synced[f.path];
    state.tip = tip;
    tally.sent += out.files.length;
    writeState(state);
    if (batch.length) say(tr(`ส่งแล้ว ${tally.sent}/${send.length} ไฟล์`, `sent ${tally.sent}/${send.length} files`));
  }
  tally.dropped += forget.length;
  tally.total = Object.keys(index.files).length;
  tally.bytes = [...new Set(Object.values(index.files))].reduce((sum, sha) => sum + (index.stored[sha]?.size ?? 0), 0);
  tally.refused = Object.entries(state.refused).filter(([path, sha]) => index.files[path] === sha).length;
  return tally;
}

function describe(t: Tally): string {
  return [
    ...(t.sent ? [tr(`ส่งขึ้น ${t.sent}`, `${t.sent} sent`)] : []),
    ...(t.received ? [tr(`รับมา ${t.received}`, `${t.received} received`)] : []),
    ...(t.dropped ? [tr(`ลบตาม ${t.dropped}`, `${t.dropped} removed`)] : []),
    ...(t.clashes ? [tr(`แก้ชนกัน ${t.clashes} (เก็บไว้ทั้งสองฉบับ)`, `${t.clashes} changed on both sides (both kept)`)] : []),
    tr(`ในที่สำรองมี ${t.total} ไฟล์ ${megabytes(t.bytes)}`, `the backup holds ${t.total} files, ${megabytes(t.bytes)}`),
    ...(t.refused ? [tr(`⚠ เครื่องนี้เก็บไม่ได้ ${t.refused} ไฟล์ (ชื่อใช้กับเครื่องนี้ไม่ได้)`, `⚠ ${t.refused} cannot be kept on this computer (their names do not work here)`)] : []),
    ...(t.tooLarge.length ? [tr(`⚠ ใหญ่เกิน 1.9 GB จึงอยู่แค่เครื่องนี้: ${t.tooLarge.join(", ")}`, `⚠ over 1.9 GB, so only on this computer: ${t.tooLarge.join(", ")}`)] : []),
    ...(t.unreadable.length ? [tr(`⚠ อ่านไม่ได้ ${t.unreadable.length} ไฟล์: ${t.unreadable.slice(0, 3).join(", ")}`, `⚠ ${t.unreadable.length} cannot be read: ${t.unreadable.slice(0, 3).join(", ")}`)] : []),
  ].join(" · ");
}

export type FilesSync = { state: "none" } | { state: "synced" | "partial" | "failed" | "kept"; line: string };

export async function syncFiles(say: (line: string) => void = () => {}): Promise<FilesSync> {
  const label = tr("รูปและวิดีโอ", "images and video");
  const remote = await backupRemote();
  if (!remote) return { state: "none" };
  const raw = (await git(["config", "--get", `remote.${BACKUP_REMOTE}.url`])).text.trim();
  const slug = repoOf(raw);
  if (!slug) {
    const count = existsSync(onDisk("notes")) ? filesIn("notes").filter((path) => MEDIA.includes(extOf(path))).length : 0;
    return count ? { state: "kept", line: tr(`${label}: ${count} ไฟล์ใน notes/ อยู่แค่เครื่องนี้ เพราะ repo สำรองไม่ได้อยู่บน GitHub`, `${label}: ${count} files in notes/ are on this computer only, because the backup repo is not on GitHub`) } : { state: "none" };
  }
  try {
    return await locked(
      async (): Promise<FilesSync> => {
        const state = readState();
        rmSync(WORK, { recursive: true, force: true });
        mkdirSync(WORK, { recursive: true });
        try {
          const tally = await exchange(raw, slug, state, (line) => say(`${label}: ${line}`));
          state.failingSince = null;
          state.line = "";
          const onlyHere = tally.tooLarge.length + tally.unreadable.length;
          return tally.total || tally.dropped || onlyHere ? { state: onlyHere ? "partial" : "synced", line: `${label}: ${describe(tally)}` } : { state: "none" };
        } catch (e) {
          state.failingSince ??= new Date().toISOString();
          state.line = e instanceof Error ? e.message : String(e);
          throw e;
        } finally {
          writeState(state);
          rmSync(WORK, { recursive: true, force: true });
        }
      },
      0,
      LOCK,
    );
  } catch (e) {
    return { state: "failed", line: `${label}: ${tr("ยังไม่ครบ", "not all synced")}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

export function filesAlert(now: Date): string | null {
  const { tip, failingSince, line } = readState();
  if (!tip || !failingSince || now.getTime() - Date.parse(failingSince) < OVERDUE_MS) return null;
  return tr(`รูปและวิดีโอใน notes/ ไม่ได้สำรองมาตั้งแต่ ${failingSince.slice(0, 10)}: ${line}`, `images and video in notes/ have not been backed up since ${failingSince.slice(0, 10)}: ${line}`);
}
