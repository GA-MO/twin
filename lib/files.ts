import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { z } from "zod";
import { backupRemote, locked, MEDIA, removeEmptyFolders, speller, WINDOWS_CANNOT, WINDOWS_MAX_PATH } from "./backup.ts";
import { fetchIndex, type Index, isKnownPast, isSafePath, keepTagsApart, newPack, openStore, publish, repoOnGithub, Sha, type Store, Stored, tar } from "./files-remote.ts";
import { tr } from "./lang.ts";
import { readMachine } from "./machine.ts";
import { ROOT } from "./profile.ts";

const STATE_DIR = join(ROOT, "state");
const STATE_FILE = join(STATE_DIR, "files.json");
const LOCK = join(STATE_DIR, "files.lock");
const WORK_PREFIX = ".files-";
const PACK_BYTES = 200 * 1024 ** 2;
const LARGEST_BYTES = 1.9 * 1024 ** 3;
const DAY_MS = 24 * 60 * 60_000;
const UNATTENDED_MS = 10 * 60_000;
const LOCK_WAIT_MS = 1_000;
const LOCK_BEAT_MS = 5 * 60_000;
const MANY = 20;
const TOO_MANY = 100;

const State = z.object({
  slug: z.string().nullable(),
  tip: z.string().nullable(),
  synced: z.record(z.string(), Sha),
  hashes: z.record(z.string(), z.object({ size: z.number(), mtimeMs: z.number(), sha: Sha })),
  uploaded: z.record(Sha, Stored),
  refused: z.record(z.string(), z.object({ sha: Sha, at: z.number() })),
  damaged: z.record(z.string(), z.number()),
  checkedAt: z.number(),
  failingSince: z.number().nullable(),
  line: z.string(),
});
type State = z.infer<typeof State>;

function readState(): State {
  try {
    return State.parse(JSON.parse(readFileSync(STATE_FILE, "utf8")));
  } catch {
    return { slug: null, tip: null, synced: {}, hashes: {}, uploaded: {}, refused: {}, damaged: {}, checkedAt: 0, failingSince: null, line: "" };
  }
}

function writeState(state: State) {
  const tmp = `${STATE_FILE}.tmp-${process.pid}`;
  writeFileSync(tmp, JSON.stringify(state));
  renameSync(tmp, STATE_FILE);
}

const onDisk = (path: string) => join(ROOT, path);
const extOf = (path: string) => extname(path).slice(1).toLowerCase();
const isMedia = (path: string) => MEDIA.includes(extOf(path));
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(bytes < 1e7 ? 1 : 0)} MB`;
const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const codeOf = (e: unknown) => (e instanceof Error && "code" in e ? String(e.code) : "");
const isPastDay = (at: number) => Math.abs(Date.now() - at) >= DAY_MS;
const isLocked = (e: unknown) => ["EACCES", "EPERM", "EBUSY"].includes(codeOf(e));

function statOf(path: string) {
  try {
    return lstatSync(onDisk(path), { throwIfNoEntry: false });
  } catch (e) {
    if (["ENOTDIR", "ENAMETOOLONG", "EINVAL", "ELOOP"].includes(codeOf(e))) return undefined;
    throw e;
  }
}

function isLinkedFolder(path: string): boolean {
  try {
    return statSync(onDisk(path)).isDirectory();
  } catch {
    return false;
  }
}

type Listing = { files: string[]; leftOut: string[]; closed: string[] };

function entriesOf(folder: string, found: Listing) {
  try {
    return readdirSync(onDisk(folder), { withFileTypes: true });
  } catch (e) {
    if (codeOf(e) === "ENOENT") return [];
    if (!isLocked(e)) throw e;
    found.closed.push(folder);
    return [];
  }
}

function list(folder = "notes", found: Listing = { files: [], leftOut: [], closed: [] }): Listing {
  for (const f of entriesOf(folder, found)) {
    const path = `${folder}/${f.name}`;
    if (f.isDirectory()) {
      if (f.name !== "node_modules") list(path, found);
    } else if (f.isSymbolicLink()) {
      if (isMedia(path) || isLinkedFolder(path)) found.leftOut.push(path);
    } else if (f.isFile()) {
      if (isSafePath(path)) found.files.push(path);
      else if (isMedia(path)) found.leftOut.push(path);
    }
  }
  return found;
}

const stepsOf = (path: string) => path.split("/").map((_, i, parts) => parts.slice(0, i + 1).join("/")).slice(1);
const isBehindLink = (path: string) => stepsOf(path).some((step) => statOf(step)?.isSymbolicLink());
const isBlocked = (path: string) => statOf(path) !== undefined || stepsOf(dirname(path)).some((step) => statOf(step)?.isDirectory() === false);

async function shaOf(file: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(file).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

async function hashed(path: string, state: State): Promise<string | null> {
  const stat = statOf(path);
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

type Outgoing = { path: string; there: string | null; size: number };
type Wanted = { path: string; sha: string; here: string | null };
type Gone = { path: string; there: string };
type Plan = { send: Outgoing[]; fetch: Wanted[]; forget: Gone[]; remove: string[]; copies: Map<string, string> };
type Tally = { sent: number; received: number; removed: number; clashes: number; later: number; tooLarge: string[]; unreadable: string[]; leftOut: string[]; blocked: string[]; problems: string[] };

export type SyncOptions = { say?: (line: string) => void; isByHand?: boolean; missing?: "forget" | "restore" };
type Round = { index: Index; tip: string | null; state: State; tally: Tally; work: string; until: number; say: (line: string) => void } & Pick<SyncOptions, "isByHand" | "missing">;

function freeName(path: string, sha: string): string {
  const ext = extname(path);
  const tail = `@${readMachine()?.id ?? "copy"}-${sha.slice(0, 8)}`;
  let base = basename(path, ext);
  while (Buffer.byteLength(base + tail + ext) > 240) base = base.slice(0, -1);
  for (let n = 1; ; n++) {
    const name = `${dirname(path)}/${base}${tail}${n > 1 ? `-${n}` : ""}${ext}`;
    if (!statOf(name)) return name;
  }
}

async function makePlan({ index, state, tally, isByHand, missing }: Round): Promise<Plan> {
  const { files, leftOut, closed } = list();
  tally.leftOut = leftOut;
  tally.unreadable.push(...closed);
  const listed = new Set(files);
  const synced = Object.keys(state.synced);
  const known = [...synced.filter((path) => index.files[path]), ...Object.keys(index.files), ...synced];
  const spell = speller(known);
  const present = new Set(files.map((path) => (listed.has(spell(path)) || !statOf(spell(path)) ? path : spell(path))));
  for (const path of Object.keys(state.hashes)) if (!present.has(path)) delete state.hashes[path];
  if (missing === "restore") for (const path of Object.keys(state.synced)) if (!present.has(path)) delete state.synced[path];
  const plan: Plan = { send: [], fetch: [], forget: [], remove: [], copies: new Map() };
  let lost = 0;
  for (const path of [...new Set([...[...present].filter(isMedia), ...known])].sort()) {
    if (!present.has(path) && (closed.some((folder) => path.startsWith(`${folder}/`)) || isBehindLink(path))) continue;
    let here: string | null = null;
    try {
      if (present.has(path)) here = await hashed(path, state);
    } catch (e) {
      if (!isLocked(e)) throw e;
      tally.unreadable.push(path);
      continue;
    }
    if (here) plan.copies.set(here, path);
    const there = index.files[path] ?? null;
    const isHeld = there !== null && index.stored[there] !== undefined;
    const move = moveFor(here, there, state.synced[path] ?? null);
    const size = state.hashes[path]?.size ?? 0;
    if (move === "settled" && here) state.synced[path] = here;
    if (move === "settled" && !here) delete state.synced[path];
    const isOnlyHere = here !== null && ((!index.stored[here] && (move === "settled" || move === "delete")) || (missing === "forget" && there !== null && !isHeld));
    if (move === "send" || isOnlyHere) {
      if (size > LARGEST_BYTES) tally.tooLarge.push(path);
      else plan.send.push({ path, there, size });
    } else if (move === "forget" && there) plan.forget.push({ path, there });
    else if (move === "delete") plan.remove.push(path);
    else if ((move === "fetch" || move === "clash") && there) {
      if (!isHeld && missing === "forget" && !here) plan.forget.push({ path, there });
      else if (!isHeld) lost++;
      else if (!here && isBlocked(path)) tally.blocked.push(path);
      else if (move === "clash" && here) {
        const aside = freeName(path, here);
        renameSync(onDisk(path), onDisk(aside));
        delete state.synced[path];
        plan.copies.set(here, aside);
        plan.send.push({ path: aside, there: null, size });
        plan.fetch.push({ path, sha: there, here: null });
        tally.clashes++;
      } else if (state.refused[path]?.sha === there && !isByHand && !isPastDay(state.refused[path].at)) continue;
      else plan.fetch.push({ path, sha: there, here });
    }
  }
  if (lost) tally.problems.push(tr(`เนื้อไฟล์ของ ${lost} รูปหายจาก GitHub เครื่องที่ยังมีรูปนั้นจะส่งขึ้นใหม่เอง · ถ้าไม่มีเครื่องไหนเหลือแล้ว: bun twin.ts machines --deleted`, `the content of ${lost} pictures is gone from GitHub; a computer that still has them sends them again · if none does: bun twin.ts machines --deleted`));
  const deleted = plan.forget.filter((f) => !plan.copies.has(f.there)).length;
  const had = Object.keys(state.synced).length;
  if (missing !== "forget" && (deleted > TOO_MANY || (deleted > MANY && deleted > had / 3))) {
    plan.forget = [];
    tally.problems.push(tr(`รูปหายไปจากเครื่องนี้ ${deleted} จาก ${had} ไฟล์ จึงยังไม่ลบในที่สำรอง · ตั้งใจลบ: bun twin.ts machines --deleted · เอากลับมา: bun twin.ts machines --restore`, `${deleted} of ${had} pictures are gone from this computer, so the backup keeps them for now · deleted on purpose: bun twin.ts machines --deleted · bring them back: bun twin.ts machines --restore`));
  }
  return plan;
}

class Damaged extends Error {}

async function place({ path, sha, here }: Wanted, from: string, { state, tally, work }: Round) {
  const tmp = join(work, "incoming");
  copyFileSync(from, tmp, constants.COPYFILE_FICLONE);
  if ((await shaOf(tmp)) !== sha) throw new Damaged(tr(`ไฟล์ที่ดึงมาไม่ตรงกับต้นฉบับ: ${path}`, `the downloaded file does not match the original: ${path}`));
  if ((await hashed(path, state)) !== here) return;
  try {
    if (process.platform === "win32" && (WINDOWS_CANNOT.test(path) || onDisk(path).length > WINDOWS_MAX_PATH)) throw new Error("Windows");
    mkdirSync(dirname(onDisk(path)), { recursive: true });
    renameSync(tmp, onDisk(path));
  } catch (e) {
    if (codeOf(e) === "ENOSPC") throw e;
    state.refused[path] = { sha, at: Date.now() };
    return;
  }
  delete state.refused[path];
  state.synced[path] = sha;
  tally.received++;
}

async function receive(plan: Plan, store: Store, round: Round) {
  const { index, state, tally, work, isByHand } = round;
  const byPack = new Map<string, Wanted[]>();
  let bytes = 0;
  let largest = PACK_BYTES;
  for (const w of plan.fetch) {
    const local = plan.copies.get(w.sha);
    const isCopied = local !== undefined && (await place(w, onDisk(local), round).then(() => true, () => false));
    if (isCopied) continue;
    const { pack, size } = index.stored[w.sha]!;
    bytes += size;
    largest = Math.max(largest, size);
    byPack.set(pack, [...(byPack.get(pack) ?? []), w]);
  }
  const disk = statfsSync(ROOT);
  if (byPack.size && bytes + 3 * largest > disk.bavail * disk.bsize) throw new Error(tr(`ที่ว่างในเครื่องไม่พอรับรูปและวิดีโอ ${megabytes(bytes)}`, `not enough free disk space for ${megabytes(bytes)} of images and video`));
  for (const [pack, wanted] of byPack) {
    if (Date.now() > round.until) {
      tally.later += wanted.length;
      continue;
    }
    const folder = join(work, "in");
    const isWaiting = !isByHand && state.damaged[pack] !== undefined && !isPastDay(state.damaged[pack]);
    try {
      if (isWaiting) throw new Error(tr(`ชุดไฟล์ ${pack} บน GitHub เสีย ลองใหม่วันละครั้ง`, `the pack ${pack} on GitHub is damaged; it is tried again once a day`));
      mkdirSync(folder, { recursive: true });
      const file = await store.get(pack, folder);
      try {
        await tar(["-xf", file], folder);
      } catch (e) {
        throw new Damaged(messageOf(e));
      }
      const inside = new Map(readdirSync(folder).map((f) => [f.slice(0, 64), join(folder, f)]));
      for (const w of wanted) {
        const from = inside.get(w.sha);
        if (!from) throw new Damaged(tr(`ชุดไฟล์ ${pack} ไม่มี ${w.path}`, `the pack ${pack} does not hold ${w.path}`));
        await place(w, from, round);
      }
      delete state.damaged[pack];
    } catch (e) {
      if (codeOf(e) === "ENOSPC") throw e;
      if (e instanceof Damaged) state.damaged[pack] = Date.now();
      tally.problems.push(messageOf(e));
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    writeState(state);
    round.say(tr(`รับแล้ว ${tally.received}/${plan.fetch.length} ไฟล์`, `received ${tally.received}/${plan.fetch.length} files`));
  }
}

async function removeHere(paths: string[], { state, tally }: Round) {
  for (const path of paths) {
    try {
      if ((await hashed(path, state)) !== state.synced[path]) continue;
      rmSync(onDisk(path), { force: true });
      removeEmptyFolders(path);
    } catch (e) {
      tally.problems.push(`${path}: ${messageOf(e)}`);
      continue;
    }
    delete state.synced[path];
    delete state.hashes[path];
    tally.removed++;
  }
}

function batches(outgoing: Outgoing[]): Outgoing[][] {
  const all: Outgoing[][] = [];
  let room = 0;
  for (const o of outgoing.toSorted((a, b) => a.size - b.size)) {
    if (!all.length || o.size > room) {
      all.push([]);
      room = PACK_BYTES;
    }
    all.at(-1)!.push(o);
    room -= o.size;
  }
  return all;
}

type Sent = { path: string; there: string | null; sha: string };

async function upload(batch: Outgoing[], store: Store, { index, state, tally, work }: Round): Promise<Sent[]> {
  const stage = join(work, "out");
  mkdirSync(stage, { recursive: true });
  const sent: Sent[] = [];
  const fresh = new Map<string, number>();
  for (const { path, there } of batch) {
    if (!statOf(path)?.isFile()) continue;
    const copy = join(stage, "copy");
    try {
      copyFileSync(onDisk(path), copy, constants.COPYFILE_FICLONE);
    } catch (e) {
      if (!isLocked(e)) throw e;
      tally.unreadable.push(path);
      continue;
    }
    const sha = await shaOf(copy);
    sent.push({ path, there, sha });
    if (index.stored[sha] || state.uploaded[sha] || fresh.has(sha)) {
      rmSync(copy, { force: true });
      continue;
    }
    fresh.set(sha, Bun.file(copy).size);
    renameSync(copy, join(stage, `${sha}.${extOf(path)}`));
  }
  if (fresh.size) {
    const pack = newPack(index);
    const file = basename(pack);
    await tar(["-cf", `../${file}`, "."], stage);
    rmSync(stage, { recursive: true, force: true });
    await store.put(pack, work);
    rmSync(join(work, file), { force: true });
    for (const [sha, size] of fresh) state.uploaded[sha] = { size, pack };
    writeState(state);
  }
  rmSync(stage, { recursive: true, force: true });
  return sent;
}

async function send(plan: Plan, lostPacks: Set<string>, store: Store, round: Round) {
  const { state, tally } = round;
  const groups = batches(plan.send);
  if (!groups.length && plan.forget.length) groups.push([]);
  const isMoved = ({ there }: Gone) => plan.copies.has(there);
  for (const [i, batch] of groups.entries()) {
    if (Date.now() > round.until) {
      tally.later += groups.slice(i).flat().length;
      return;
    }
    const sent = await upload(batch, store, round);
    const forget = plan.forget.filter((f) => (isMoved(f) ? i === groups.length - 1 : i === 0));
    const { tip, index } = await publish(round.tip, (latest) => {
      for (const { path, there, sha } of sent) {
        const held = state.uploaded[sha] ?? latest.stored[sha];
        if (!held || (latest.files[path] ?? null) !== there) continue;
        latest.stored[sha] = held;
        latest.files[path] = sha;
      }
      for (const { path, there } of forget) if (latest.files[path] === there) delete latest.files[path];
    });
    dropPacks(index.stored, lostPacks);
    Object.assign(round, { tip, index });
    Object.assign(state, { tip, uploaded: {} });
    const accepted = sent.filter(({ path, sha }) => index.files[path] === sha);
    for (const { path, sha } of accepted) state.synced[path] = sha;
    for (const { path } of forget) if (!index.files[path]) delete state.synced[path];
    tally.sent += accepted.length;
    tally.later += sent.length - accepted.length;
    tally.removed += forget.length;
    writeState(state);
    if (batch.length) round.say(tr(`ส่งแล้ว ${tally.sent}/${plan.send.length} ไฟล์`, `sent ${tally.sent}/${plan.send.length} files`));
  }
}

function dropPacks(stored: Index["stored"], packs: Set<string>) {
  for (const [sha, { pack }] of Object.entries(stored)) if (packs.has(pack)) delete stored[sha];
}

async function exchange(slug: string, round: Round) {
  const { state, tally } = round;
  if (!existsSync(onDisk("notes")) && Object.keys(state.synced).length) throw new Error(tr("ไม่พบโฟลเดอร์ notes จึงไม่ sync รูป เพื่อไม่ให้เครื่องอื่นลบตาม", "the notes folder is missing, so no pictures were synced and the other computers keep theirs"));
  Object.assign(round, await fetchIndex());
  if (state.slug !== slug || !(await isKnownPast(state.tip, round.tip))) state.synced = {};
  if (state.slug !== slug) state.uploaded = {};
  Object.assign(state, { slug, tip: round.tip });
  let store: Store | null = null;
  let lostPacks = new Set<string>();
  const packs = new Set([...Object.values(round.index.stored), ...Object.values(state.uploaded)].map((s) => s.pack));
  if (packs.size && (round.isByHand || isPastDay(state.checkedAt))) {
    store = await openStore(slug);
    lostPacks = await store.missing(packs);
    dropPacks(round.index.stored, lostPacks);
    dropPacks(state.uploaded, lostPacks);
    state.checkedAt = Date.now();
  }
  const plan = await makePlan(round);
  writeState(state);
  if (plan.send.length || plan.fetch.length || plan.forget.length) store ??= await openStore(slug);
  if (store) {
    await receive(plan, store, round).catch((e: unknown) => tally.problems.push(messageOf(e)));
    await send(plan, lostPacks, store, round).catch((e: unknown) => tally.problems.push(messageOf(e)));
  }
  await removeHere(plan.remove, round);
}

const some = (paths: string[]) => `${paths.slice(0, 3).join(", ")}${paths.length > 3 ? " …" : ""}`;

function describe({ index, state, tally: t }: Round): string {
  const kept = Object.values(index.files).filter((sha) => index.stored[sha]);
  const bytes = [...new Set(kept)].reduce((sum, sha) => sum + index.stored[sha]!.size, 0);
  const refused = [...t.blocked, ...Object.entries(state.refused).filter(([path, { sha }]) => index.files[path] === sha).map(([path]) => path)];
  return [
    ...t.problems.map((p) => `⚠ ${p}`),
    ...(t.sent ? [tr(`ส่งขึ้น ${t.sent}`, `${t.sent} sent`)] : []),
    ...(t.received ? [tr(`รับมา ${t.received}`, `${t.received} received`)] : []),
    ...(t.removed ? [tr(`ลบตาม ${t.removed}`, `${t.removed} removed`)] : []),
    ...(t.clashes ? [tr(`แก้ชนกัน ${t.clashes} (เก็บไว้ทั้งสองฉบับ)`, `${t.clashes} changed on both sides (both kept)`)] : []),
    tr(`ในที่สำรองมี ${kept.length} ไฟล์ ${megabytes(bytes)}`, `the backup holds ${kept.length} files, ${megabytes(bytes)}`),
    ...(t.later ? [tr(`เหลืออีก ${t.later} ไฟล์ ทำต่อรอบหน้า`, `${t.later} left for the next sync`)] : []),
    ...(refused.length ? [tr(`⚠ เครื่องนี้เก็บไม่ได้ ${refused.length} ไฟล์ (ชื่อใช้กับเครื่องนี้ไม่ได้ เขียนลงโฟลเดอร์นั้นไม่ได้ หรือมีของชื่อเดียวกันขวางอยู่): ${some(refused)}`, `⚠ ${refused.length} cannot be kept on this computer (the name does not work here, the folder cannot be written, or something else has that name): ${some(refused)}`)] : []),
    ...(t.tooLarge.length ? [tr(`⚠ ใหญ่เกิน 1.9 GB จึงอยู่แค่เครื่องนี้: ${some(t.tooLarge)}`, `⚠ over 1.9 GB, so only on this computer: ${some(t.tooLarge)}`)] : []),
    ...(t.unreadable.length ? [tr(`⚠ อ่านไม่ได้ ${t.unreadable.length} ไฟล์: ${some(t.unreadable)}`, `⚠ ${t.unreadable.length} cannot be read: ${some(t.unreadable)}`)] : []),
    ...(t.leftOut.length ? [tr(`ไม่ได้สำรอง ${t.leftOut.length} รายการ เพราะเป็นลิงก์หรือชื่อขึ้นต้นด้วยจุด: ${some(t.leftOut)}`, `${t.leftOut.length} not backed up, being links or named with a leading dot: ${some(t.leftOut)}`)] : []),
  ].join(" · ");
}

export type FilesSync = { state: "none" } | { state: "synced" | "partial" | "failed" | "kept"; line: string };

async function syncTo(slug: string, { say = () => {}, ...options }: SyncOptions, label: string): Promise<FilesSync> {
  const state = readState();
  const work = join(STATE_DIR, `${WORK_PREFIX}${process.pid}`);
  for (const f of readdirSync(STATE_DIR)) if (f.startsWith(WORK_PREFIX) && isPastDay(statSync(join(STATE_DIR, f)).mtimeMs)) rmSync(join(STATE_DIR, f), { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
  mkdirSync(work);
  const tally: Tally = { sent: 0, received: 0, removed: 0, clashes: 0, later: 0, tooLarge: [], unreadable: [], leftOut: [], blocked: [], problems: [] };
  const beat = setInterval(() => existsSync(LOCK) && utimesSync(LOCK, new Date(), new Date()), LOCK_BEAT_MS);
  const round: Round = { index: { version: 1, files: {}, stored: {} }, tip: null, state, tally, work, until: options.isByHand ? Infinity : Date.now() + UNATTENDED_MS, say: (line) => say(`${label}: ${line}`), ...options };
  try {
    await keepTagsApart();
    await exchange(slug, round);
  } catch (e) {
    tally.problems.push(messageOf(e));
  } finally {
    clearInterval(beat);
    rmSync(work, { recursive: true, force: true });
  }
  state.failingSince = tally.problems.length ? (state.failingSince ?? Date.now()) : null;
  state.line = tally.problems[0] ?? "";
  writeState(state);
  if (tally.problems.length) return { state: "failed", line: `${label}: ${describe(round)}` };
  const isPartial = tally.later + tally.tooLarge.length + tally.unreadable.length + tally.leftOut.length > 0;
  if (!isPartial && !tally.removed && !Object.keys(round.index.files).length) return { state: "none" };
  return { state: isPartial ? "partial" : "synced", line: `${label}: ${describe(round)}` };
}

export async function syncFiles(options: SyncOptions = {}): Promise<FilesSync> {
  const label = tr("รูปและวิดีโอ", "images and video");
  try {
    if (!(await backupRemote())) return { state: "none" };
    const slug = await repoOnGithub();
    if (slug) return await locked(() => syncTo(slug, options, label), LOCK_WAIT_MS, LOCK);
    const { files, leftOut, closed } = list();
    const count = files.filter(isMedia).length + leftOut.length + closed.length;
    return count ? { state: "kept", line: tr(`${label}: ${count} ไฟล์ใน notes/ อยู่แค่เครื่องนี้ เพราะ repo สำรองไม่ได้อยู่บน GitHub`, `${label}: ${count} files in notes/ are on this computer only, because the backup repo is not on GitHub`) } : { state: "none" };
  } catch (e) {
    return { state: "failed", line: `${label}: ⚠ ${messageOf(e)}` };
  }
}

export function filesAlert(): string | null {
  const { tip, failingSince, line } = readState();
  if (!tip || !failingSince || !isPastDay(failingSince)) return null;
  const since = new Date(failingSince).toLocaleDateString("sv-SE");
  return tr(`รูปและวิดีโอใน notes/ sync ไม่ครบมาตั้งแต่ ${since}: ${line}`, `images and video in notes/ have not fully synced since ${since}: ${line}`);
}
