import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BACKUP_REF, git, must, withSave, writeFile } from "./backup.ts";
import { tr } from "./lang.ts";
import { PAGE_NAME } from "./mods.ts";
import { ROOT } from "./profile.ts";
import { findVersion, readBlobs, shortHash, whenOf } from "./versions.ts";

const KINDS = ["pages", "looks"] as const;
type Kind = (typeof KINDS)[number];
type Mod = { kind: Kind; name: string; label: string; path: string };
type Files = Map<string, { mode: string; blob: string }>;
type Version = { hash: string; at: string; name: string | null; files: Files; sign: string };

const STORE = "store/";
const modOf = (kind: Kind, name: string): Mod => ({ kind, name, label: `${kind}/${name}`, path: `profile/${kind}/${name}` });
const signOf = (files: Files) => [...files].map(([file, { blob }]) => `${file} ${blob}`).sort().join("\n");
const hasBackup = async () => (await git(["rev-parse", "-q", "--verify", BACKUP_REF])).ok;

async function filesAt(commit: string, path: string): Promise<{ files: Files; store: Files }> {
  const { text } = await must("ls-tree", ["ls-tree", "-r", "-z", commit, "--", `${path}/`]);
  const [files, store]: Files[] = [new Map(), new Map()];
  for (const line of text.split("\0").filter(Boolean)) {
    const at = line.indexOf("\t");
    const [mode = "", , blob = ""] = line.slice(0, at).split(" ");
    const file = line.slice(at + 1 + path.length + 1);
    if (mode.startsWith("100")) (file.startsWith(STORE) ? store : files)!.set(file, { mode, blob });
  }
  return { files: files!, store: store! };
}

async function liveSign(path: string): Promise<string> {
  const dir = join(ROOT, path);
  if (!existsSync(dir)) return "";
  const names = readdirSync(dir, { recursive: true, withFileTypes: true }).flatMap((f) => (f.isFile() ? [join(f.parentPath, f.name).slice(dir.length + 1).replaceAll("\\", "/")] : [])).filter((f) => !f.startsWith(STORE));
  if (!names.length) return "";
  const hashes = (await must("hash-object", ["hash-object", "--stdin-paths"], { stdin: names.map((n) => `${path}/${n}\n`).join("") })).text.trim().split("\n");
  return names.map((n, i) => `${n} ${hashes[i]}`).sort().join("\n");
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
    rows.map(async (row) => {
      const { files } = await filesAt(row.hash, path);
      return { ...row, files, sign: signOf(files) };
    }),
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

const NAMED_MOST = 4;

function changeWords(files: Files, before: Files | undefined): string {
  if (!files.size) return tr("ถูกลบ", "deleted");
  if (!before?.size) return tr("รุ่นแรก", "first version");
  const names = [
    ...[...files].flatMap(([f, { blob }]) => (before.get(f)?.blob === blob ? [] : [`${before.has(f) ? "~" : "+"}${f}`])),
    ...[...before.keys()].flatMap((f) => (files.has(f) ? [] : [`-${f}`])),
  ];
  return names.length > NAMED_MOST ? `${names.slice(0, NAMED_MOST).join(", ")} +${names.length - NAMED_MOST}` : names.join(", ");
}

export async function modLog(given: string): Promise<string> {
  const mod = await find(given);
  const versions = await versionsOf(mod);
  const now = await liveSign(mod.path);
  const states = versions.reduceRight<{ version: Version; names: string[] }[]>((all, v) => {
    const last = all.at(-1);
    if (last?.version.sign === v.sign) last.names.push(...(v.name ? [v.name] : []));
    else all.push({ version: v, names: v.name ? [v.name] : [] });
    return all;
  }, []);
  const lines = states.map(({ version: v, names }, i) => [whenOf(v.at), shortHash(v.hash), ...names, changeWords(v.files, states[i - 1]?.version.files), ...(i === states.length - 1 && v.sign === now ? [tr("ที่ใช้อยู่ตอนนี้", "in use now")] : [])].join(" · "));
  if (states.at(-1)?.version.sign !== now) lines.push(tr("ที่ใช้อยู่ตอนนี้ยังไม่ได้เก็บเป็นรุ่น: รอบสำรองรายชั่วโมงจะเก็บให้", "what is in use now is not kept as a version yet: the hourly backup will keep it"));
  return [mod.label, ...lines.reverse()].join("\n");
}

export async function modSave(given: string, reason: string): Promise<string> {
  const mod = await find(given);
  const words = reason.replace(/\s+/g, " ").trim();
  const hash = await withSave((saveHere) => saveHere(`${mod.label}: ${tr(`ก่อน "${words}"`, `before "${words}"`)}`));
  return tr(`เก็บ ${mod.label} เป็นรุ่น ${shortHash(hash)} แล้ว: แก้ได้เลย`, `${mod.label} is kept as version ${shortHash(hash)}: go ahead and change it`);
}

async function put(path: string, wanted: Files, now: Files) {
  const names = [...wanted.keys()];
  const bytes = await readBlobs(names.map((n) => wanted.get(n)!.blob));
  if (bytes.includes(null)) throw new Error(tr("อ่านรุ่นนั้นไม่ครบ จึงไม่ได้เขียนอะไร", "that version could not be read whole, so nothing was written"));
  names.forEach((name, i) => writeFile(`${path}/${name}`, wanted.get(name)!.mode, bytes[i]!));
  for (const name of now.keys()) if (!wanted.has(name)) rmSync(join(ROOT, path, name), { force: true });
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
    const before = await liveSign(path);
    const wasDeleted = before === "";
    const isSame = before === version.sign;
    const from = `${whenOf(version.at)} (${shortHash(version.hash)})`;
    if (isSame && !hasMemory) return { kind, name, lines: [tr(`${label} เหมือนรุ่น ${from} อยู่แล้ว`, `${label} is already the same as ${from}`)] };
    const head = await saveHere();
    if ((await liveSign(path)) !== before) throw new Error(tr("มีคนแก้หน้านี้ระหว่างย้อน จึงไม่ได้เขียนทับ: รันคำสั่งเดิมอีกครั้ง", "this was changed during the restore, so nothing was overwritten: run the same command again"));
    const now = await filesAt(head, path);
    const store = hasMemory ? (await filesAt(version.hash, path)).store : wasDeleted ? await lastStore(path) : null;
    await put(path, version.files, now.files);
    if (store) await put(path, store, now.store);
    const said = tr(`ย้อน ${label} กลับไปเป็นรุ่น ${from}`, `${label} went back to ${from}`);
    const kept = shortHash(await saveHere(`${label}: ${tr(`ย้อนกลับไปเป็นรุ่น ${from}`, `went back to ${from}`)}`));
    const memory = kind === "looks" ? [] : [hasMemory ? tr("สิ่งที่หน้านี้จำไว้กลับไปเป็นของรุ่นนั้นด้วย", "what it remembers went back too") : wasDeleted ? tr("สิ่งที่หน้านี้จำไว้กลับมาเป็นชุดล่าสุดก่อนถูกลบ", "what it remembers is back as it was before it was deleted") : tr("สิ่งที่หน้านี้จำไว้ยังเป็นของวันนี้ (เอากลับด้วย: เติม --memory)", "what it remembers stays as it is today (to take that back too, add --memory)")];
    return { kind, name, lines: [tr(`${said} · เก็บเป็นรุ่น ${kept}`, `${said} · kept as version ${kept}`), ...memory] };
  });
}

