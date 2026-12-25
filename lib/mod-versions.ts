import { type Dirent, existsSync, lstatSync, readdirSync, rmdirSync, rmSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { BACKUP_REF, git, isLeftOut, limited, must, withSave, writeFile } from "./backup.ts";
import { tr } from "./lang.ts";
import { PAGE_NAME } from "./mods.ts";
import { ROOT } from "./profile.ts";
import { findVersion, readBlobs, shortHash, whenOf } from "./versions.ts";

const KINDS = ["pages", "looks"] as const;
type Kind = (typeof KINDS)[number];
type Mod = { kind: Kind; name: string; label: string; path: string };
type Files = Map<string, { mode: string; blob: string }>;
type Version = { hash: string; at: string; name: string | null; files: Files; store: Files; links: string[]; sign: string };

const STORE = "store/";
const LINK = "120000";
const modOf = (kind: Kind, name: string): Mod => ({ kind, name, label: `${kind}/${name}`, path: `profile/${kind}/${name}` });
const fold = (file: string) => file.normalize("NFC").toLowerCase();
const signOf = (files: Map<string, { blob: string }>) => [...files].map(([file, { blob }]) => `${fold(file)} ${blob}`).sort().join("\n");
const hasBackup = async () => (await git(["rev-parse", "-q", "--verify", BACKUP_REF])).ok;

async function filesAt(commit: string, path: string): Promise<{ files: Files; store: Files; links: string[] }> {
  const { text } = await must("ls-tree", ["ls-tree", "-r", "-z", commit, "--", `${path}/`]);
  const files: Files = new Map();
  const store: Files = new Map();
  const links: string[] = [];
  for (const line of text.split("\0").filter(Boolean)) {
    const at = line.indexOf("\t");
    const [mode = "", , blob = ""] = line.slice(0, at).split(" ");
    const file = line.slice(at + 1 + path.length + 1);
    if (mode === LINK) links.push(file);
    else if (mode.startsWith("100")) (file.startsWith(STORE) ? store : files).set(file, { mode, blob });
  }
  return { files, store, links };
}

type Live = { files: Map<string, { blob: string }>; links: string[]; leftOut: string[] };

async function liveAt(path: string): Promise<Live> {
  const dir = join(ROOT, path);
  const at = lstatSync(dir, { throwIfNoEntry: false });
  if (at?.isSymbolicLink()) return { files: new Map(), links: [path], leftOut: [] };
  const found = at ? readdirSync(dir, { recursive: true, withFileTypes: true }) : [];
  const nameOf = (f: Dirent) => {
    const name = join(f.parentPath, f.name).slice(dir.length + 1);
    return sep === "/" ? name : name.replaceAll(sep, "/");
  };
  const all = found.filter((f) => f.isFile()).map(nameOf);
  const names = all.filter((f) => !f.startsWith(STORE) && !isLeftOut(f));
  const hashes = names.length ? (await must("hash-object", ["hash-object", "--stdin-paths"], { stdin: names.map((n) => `${path}/${n}\n`).join("") })).text.trim().split("\n") : [];
  return { files: new Map(names.map((n, i) => [n, { blob: hashes[i] ?? "" }])), links: found.filter((f) => f.isSymbolicLink()).map(nameOf), leftOut: all.filter(isLeftOut) };
}

const NAMED_MOST = 4;
const few = (names: string[]) => (names.length > NAMED_MOST ? `${names.slice(0, NAMED_MOST).join(", ")} +${names.length - NAMED_MOST}` : names.join(", "));

function mustBeKept(live: Live, saved: Files, label: string) {
  if (live.links.length) throw new Error(tr(`${label} มี symlink จึงเก็บและย้อนไม่ได้ครบ: ${few(live.links)} · เอาไฟล์จริงมาไว้แทน`, `${label} holds a symlink, so it can be neither kept whole nor brought back: ${few(live.links)} · put the real files there instead`));
  const kept = new Map([...saved].map(([file, { blob }]) => [fold(file), blob]));
  const missing = [...live.files].flatMap(([file, { blob }]) => (kept.get(fold(file)) === blob ? [] : [file]));
  if (missing.length) throw new Error(tr(`สำรอง ${label} ไม่ได้ครบ จึงหยุดไว้ ไม่มีอะไรถูกแก้: ${few(missing)} · ถ้าในโฟลเดอร์มี .git ให้เอาออก ถ้ามีคนแก้อยู่ให้รันอีกครั้ง`, `${label} could not be kept whole, so this stopped and nothing was changed: ${few(missing)} · if the folder holds a .git, take it out; if somebody was changing it, run this again`));
}

async function versionsOf({ label, path }: Mod): Promise<Version[]> {
  if (!(await hasBackup())) return [];
  const [all, changed] = await Promise.all([
    must("log", ["log", "--format=%H%x09%cI%x09%s", BACKUP_REF]),
    must("log", ["log", "--full-history", "--format=%H", BACKUP_REF, "--", path, `:(exclude)${path}/store`]),
  ]);
  const isChange = new Set(changed.text.split("\n"));
  const rows = all.text.split("\n").filter(Boolean).flatMap((line) => {
    const [hash = "", at = "", ...rest] = line.split("\t");
    const subject = rest.join("\t");
    const name = subject.startsWith(`${label}: `) ? subject.slice(label.length + 2) : null;
    return isChange.has(hash) || name ? [{ hash, at, name }] : [];
  });
  return Promise.all(
    rows.map((row) =>
      limited(async () => {
        const { files, store, links } = await filesAt(row.hash, path);
        return { ...row, files, store, links, sign: signOf(files) };
      }),
    ),
  );
}

export async function modNames(): Promise<string[]> {
  if (!(await hasBackup())) return [];
  const { text } = await must("log", ["log", "-z", "--format=", "--name-only", BACKUP_REF, "--", ...KINDS.map((k) => `profile/${k}`)]);
  return [...new Set(text.split("\0").flatMap((p) => p.trim().match(/^profile\/((?:pages|looks)\/[^/]+)\//)?.[1] ?? []))].sort();
}

async function find(given: string): Promise<Mod> {
  const [first = "", second] = given.split("/");
  const kinds = second === undefined ? KINDS : KINDS.filter((k) => k === first);
  const name = second ?? first;
  const known = await modNames();
  const found = PAGE_NAME.test(name) ? kinds.map((k) => modOf(k, name)).filter((m) => existsSync(join(ROOT, m.path)) || known.includes(m.label)) : [];
  if (found.length === 1) return found[0]!;
  if (found.length) throw new Error(tr(`${name} มีทั้งหน้าและตัวละคร เลือกหนึ่ง: ${found.map((m) => m.label).join(", ")}`, `${name} is both a page and a character, pick one: ${found.map((m) => m.label).join(", ")}`));
  throw new Error(tr(`ไม่มีหน้าหรือตัวละครชื่อ ${given} · เคยมี: ${known.join(", ") || "-"}`, `there is no page or character named ${given} · there have been: ${known.join(", ") || "-"}`));
}

function changeWords(files: Files, before: Files | undefined): string {
  if (!files.size) return tr("ถูกลบ", "deleted");
  if (!before?.size) return tr("รุ่นแรก", "first version");
  const names = [
    ...[...files].flatMap(([f, { blob }]) => (before.get(f)?.blob === blob ? [] : [`${before.has(f) ? "~" : "+"}${f}`])),
    ...[...before.keys()].flatMap((f) => (files.has(f) ? [] : [`-${f}`])),
  ];
  return few(names);
}

const statesOf = (versions: Version[]) =>
  versions.reduceRight<{ version: Version; names: string[] }[]>((all, v) => {
    const last = all.at(-1);
    if (last?.version.sign === v.sign) last.names.push(...(v.name ? [v.name] : []));
    else all.push({ version: v, names: v.name ? [v.name] : [] });
    return all;
  }, []);
const listedNow = async (mod: Mod, saved: string) => shortHash(statesOf(await versionsOf(mod)).at(-1)?.version.hash ?? saved);

export async function modLog(given: string): Promise<string> {
  const mod = await find(given);
  const now = signOf((await liveAt(mod.path)).files);
  const states = statesOf(await versionsOf(mod));
  const isDeleted = tr("ตอนนี้ไม่มีหน้านี้แล้ว: mod restore เอากลับมาได้ พร้อมสิ่งที่จำไว้", "it is not here now: mod restore brings it back, with what it remembered");
  const lines = states.map(({ version: v, names }, i) => [whenOf(v.at), shortHash(v.hash), ...names, changeWords(v.files, states[i - 1]?.version.files), ...(i === states.length - 1 && v.sign === now ? [now === "" ? isDeleted : tr("ที่ใช้อยู่ตอนนี้", "in use now")] : [])].join(" · "));
  if (states.at(-1)?.version.sign !== now) lines.push(now === "" ? isDeleted : tr("ที่ใช้อยู่ตอนนี้ยังไม่ได้เก็บเป็นรุ่น: รอบสำรองรายชั่วโมงจะเก็บให้", "what is in use now is not kept as a version yet: the hourly backup will keep it"));
  return [mod.label, ...lines.reverse()].join("\n");
}

export async function modSave(given: string, reason: string): Promise<{ hash: string; line: string }> {
  const mod = await find(given);
  const words = reason.replace(/\s+/g, " ").trim();
  const live = await liveAt(mod.path);
  const hash = await withSave(async (saveHere) => {
    const head = await saveHere(`${mod.label}: ${tr(`ก่อน "${words}"`, `before "${words}"`)}`);
    mustBeKept(live, (await filesAt(head, mod.path)).files, mod.label);
    return head;
  });
  const without = live.leftOut.length ? tr(` · ไฟล์ที่การสำรองไม่เก็บ: ${few(live.leftOut)}`, ` · not kept, because the backup leaves these out: ${few(live.leftOut)}`) : "";
  const listed = await listedNow(mod, hash);
  const line = tr(`เก็บ ${mod.label} เป็นรุ่น ${listed} แล้ว: แก้ได้เลย${without}`, `${mod.label} is kept as version ${listed}: go ahead and change it${without}`);
  return { hash, line };
}

async function put(path: string, wanted: Files, now: Files) {
  const names = [...wanted.keys()];
  const bytes = await readBlobs(names.map((n) => wanted.get(n)!.blob));
  if (bytes.includes(null)) throw new Error(tr("อ่านรุ่นนั้นไม่ครบ จึงไม่ได้เขียนอะไร", "that version could not be read whole, so nothing was written"));
  for (const name of now.keys()) if (!wanted.has(name)) removeFile(path, name);
  names.forEach((name, i) => writeFile(`${path}/${name}`, wanted.get(name)!.mode, bytes[i]!));
}

function removeFile(path: string, name: string) {
  rmSync(join(ROOT, path, name), { force: true });
  for (let dir = dirname(name); dir !== "."; dir = dirname(dir)) {
    const folder = join(ROOT, path, dir);
    if (!existsSync(folder)) continue;
    if (readdirSync(folder).length) return;
    rmdirSync(folder);
  }
}

async function lastStore(path: string): Promise<Files> {
  const { text } = await must("log", ["log", "--full-history", "--format=%H", BACKUP_REF, "--", `${path}/store`]);
  for (const hash of text.split("\n").filter(Boolean)) {
    const { store } = await filesAt(hash, path);
    if (store.size) return store;
  }
  return new Map();
}

export type WentBack = { kind: Kind; name: string; lines: string[] };

export async function modRestore(given: string, ref: string, hasMemory: boolean): Promise<WentBack> {
  const mod = await find(given);
  const { path, label, kind, name } = mod;
  return withSave(async (saveHere) => {
    const version = findVersion(await versionsOf(mod), ref, `bun twin.ts mod log ${given}`);
    if (!version.files.size) throw new Error(tr(`${label} ถูกลบอยู่ในรุ่น ${shortHash(version.hash)}: เลือกรุ่นก่อนหน้านั้น`, `${label} was deleted in version ${shortHash(version.hash)}: pick the one before it`));
    if (version.links.length) throw new Error(tr(`รุ่น ${shortHash(version.hash)} มี symlink จึงย้อนกลับไปไม่ได้: ${few(version.links)}`, `version ${shortHash(version.hash)} holds a symlink, so it cannot be brought back: ${few(version.links)}`));
    const live = await liveAt(path);
    const before = signOf(live.files);
    const wasDeleted = before === "";
    const isSame = before === version.sign;
    const from = `${whenOf(version.at)} (${shortHash(version.hash)})`;
    if (isSame && !hasMemory) return { kind, name, lines: [tr(`${label} เหมือนรุ่น ${from} อยู่แล้ว`, `${label} is already the same as ${from}`)] };
    const head = await saveHere();
    const now = await filesAt(head, path);
    mustBeKept(live, now.files, label);
    if (signOf((await liveAt(path)).files) !== before) throw new Error(tr("มีคนแก้หน้านี้ระหว่างย้อน จึงไม่ได้เขียนทับ: รันคำสั่งเดิมอีกครั้ง", "this was changed during the restore, so nothing was overwritten: run the same command again"));
    const wasListed = await listedNow(mod, head);
    const store = hasMemory ? version.store : wasDeleted ? await lastStore(path) : null;
    await put(path, version.files, now.files);
    if (store) await put(path, store, now.store);
    const said = tr(`ย้อน ${label} กลับไปเป็นรุ่น ${from}`, `${label} went back to ${from}`);
    await saveHere(`${label}: ${tr(`ย้อนกลับไปเป็นรุ่น ${from}`, `went back to ${from}`)}`);
    const memory = kind === "looks" ? [] : [hasMemory ? tr("สิ่งที่หน้านี้จำไว้กลับไปเป็นของรุ่นนั้นด้วย", "what it remembers went back too") : wasDeleted ? tr("สิ่งที่หน้านี้จำไว้กลับมาเป็นชุดล่าสุดก่อนถูกลบ", "what it remembers is back as it was before it was deleted") : tr("สิ่งที่หน้านี้จำไว้ยังเป็นของวันนี้ (เอากลับด้วย: เติม --memory)", "what it remembers stays as it is today (to take that back too, add --memory)")];
    return { kind, name, lines: [wasDeleted ? said : tr(`${said} · ของก่อนย้อนอยู่ที่รุ่น ${wasListed}`, `${said} · what was there before is version ${wasListed}`), ...memory] };
  });
}

