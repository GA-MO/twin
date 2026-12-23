import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { BACKUP_REF, git, must, UNNAMED, withSave, writeFile } from "./backup.ts";
import { problemsIn } from "./identity.ts";
import { ROOT } from "./profile.ts";

const Entry = z.looseObject({ id: z.string().min(1) });
type Entry = z.infer<typeof Entry>;

const LISTS = {
  rule: { file: "rules.json", key: "rules", label: "กฎ", loaded: ["rule", "status"] },
  redline: { file: "red-lines.json", key: "redLines", label: "เส้นห้าม", loaded: ["never"] },
  autonomy: { file: "autonomy.json", key: "categories", label: "ระดับการทำแทน", loaded: ["name", "level", "criteria", "ceiling"] },
} as const;
type ListKind = keyof typeof LISTS;
const LIST_KINDS = ["rule", "redline", "autonomy"] as const satisfies ListKind[];
const KINDS = [...LIST_KINDS, "prose"] as const;
const PROSE = "mode/SKILL.md";
const FILES = [PROSE, "rules.json", "red-lines.json", "autonomy.json"] as const;
type File = (typeof FILES)[number];
const inBackup = (file: File) => `profile/${file}`;

type Files = Record<File, Uint8Array<ArrayBuffer> | null>;
type Part = { id: string; title?: string; text: string } & ({ kind: "prose" } | { kind: ListKind; entry: Entry });
type Parts = { parts: Part[]; unreadable: File[] };
type Version = { hash: string; at: string; parents: string[]; name: string | null; files: Files };

const filesOf = (read: (file: File) => Files[File]): Files => ({ [PROSE]: read(PROSE), "rules.json": read("rules.json"), "red-lines.json": read("red-lines.json"), "autonomy.json": read("autonomy.json") });
const textOf = (bytes: Uint8Array) => new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
const bytesOf = (text: string) => new Uint8Array(new TextEncoder().encode(text));
const sameBytes = (a: Files[File], b: Files[File]) => (a && b ? Buffer.from(a).equals(b) : a === b);
const isSame = (a: Files, b: Files) => FILES.every((f) => sameBytes(a[f], b[f]));

const live = (): Files =>
  filesOf((file) => {
    const path = join(ROOT, inBackup(file));
    return statSync(path, { throwIfNoEntry: false })?.isFile() ? new Uint8Array(readFileSync(path)) : null;
  });

async function readBlobs(names: string[]): Promise<Files[File][]> {
  if (!names.length) return [];
  const { bytes } = await must("cat-file", ["cat-file", "--batch"], { stdin: names.map((n) => `${n}\n`).join("") });
  let at = 0;
  return names.map(() => {
    const end = bytes.indexOf(10, at);
    const size = textOf(bytes.subarray(at, end)).match(/^\S+ \w+ (\d+)$/)?.[1];
    at = end + 1;
    if (size === undefined) return null;
    const body = bytes.slice(at, at + Number(size));
    at += Number(size) + 1;
    return body;
  });
}

async function filesAt(commits: string[]): Promise<Map<string, Files>> {
  const blobs = await readBlobs(commits.flatMap((c) => FILES.map((f) => `${c}:${inBackup(f)}`)));
  return new Map(commits.map((c, i) => [c, filesOf((f) => blobs[i * FILES.length + FILES.indexOf(f)] ?? null)]));
}

async function history(): Promise<{ versions: Version[]; at: Map<string, Files> }> {
  if (!(await git(["rev-parse", "-q", "--verify", BACKUP_REF])).ok) return { versions: [], at: new Map() };
  const [all, changed] = await Promise.all([
    must("log", ["log", "--format=%H%x09%P%x09%cI%x09%s", BACKUP_REF]),
    must("log", ["log", "--full-history", "--format=%H", BACKUP_REF, "--", ...FILES.map(inBackup)]),
  ]);
  const isChange = new Set(changed.text.split("\n"));
  const rows = all.text.split("\n").filter(Boolean).flatMap((line) => {
    const [hash = "", parents = "", at = "", ...subject] = line.split("\t");
    const name = UNNAMED.test(subject.join("\t")) ? null : subject.join("\t");
    return isChange.has(hash) || name ? [{ hash, at, name, parents: parents.split(" ").filter(Boolean) }] : [];
  });
  const at = await filesAt([...new Set(rows.flatMap((r) => [r.hash, ...r.parents.slice(0, 1)]))]);
  return { at, versions: rows.flatMap((r) => (at.has(r.hash) ? [{ ...r, files: at.get(r.hash)! }] : [])) };
}

type Section = { id: string; title: string; text: string };

function sections(text: string, hasFences = true): Section[] {
  const out: Section[] = [{ id: "intro", title: "intro", text: "" }];
  let isCode = false;
  for (const line of text.split(/(?<=\n)/)) {
    if (hasFences && /^\s*(```|~~~)/.test(line)) isCode = !isCode;
    const title = isCode ? undefined : line.match(/^## +(.+)/)?.[1]?.trim();
    if (title) out.push({ id: title.split(" (")[0]!, title, text: line });
    else out.at(-1)!.text += line;
  }
  return isCode ? sections(text, false) : out;
}

function numbered<T extends { id: string }>(items: T[]): T[] {
  const seen = new Map<string, number>();
  return items.map((item) => {
    const n = (seen.get(item.id) ?? 0) + 1;
    seen.set(item.id, n);
    return n === 1 ? item : { ...item, id: `${item.id} #${n}` };
  });
}

function entriesOf(kind: ListKind, bytes: Uint8Array): Entry[] | null {
  try {
    const parsed = z.looseObject({ [LISTS[kind].key]: z.array(Entry) }).safeParse(JSON.parse(textOf(bytes)));
    return parsed.success ? z.array(Entry).parse(parsed.data[LISTS[kind].key]) : null;
  } catch {
    return null;
  }
}

function partsOf(files: Files): Parts {
  const parts: Part[] = [];
  const unreadable: File[] = [];
  for (const kind of LIST_KINDS) {
    const { file } = LISTS[kind];
    const bytes = files[file];
    if (!bytes) continue;
    const entries = entriesOf(kind, bytes);
    if (!entries) unreadable.push(file);
    else parts.push(...numbered(entries.map((entry): Part & { kind: ListKind } => ({ kind, id: entry.id, text: JSON.stringify(entry), entry }))));
  }
  const prose = files[PROSE];
  if (prose) parts.push(...numbered(sections(textOf(prose)).map((s) => ({ kind: "prose" as const, ...s }))));
  return { parts, unreadable };
}

const keyOf = (p: Part) => `${p.kind}:${p.id}`;
type Change = { sign: "+"; after: Part } | { sign: "-"; before: Part } | { sign: "~"; before: Part; after: Part };
const partOf = (c: Change) => (c.sign === "-" ? c.before : c.after);

function changesBetween(before: Part[], after: Part[]): Change[] {
  const was = new Map(before.map((p) => [keyOf(p), p]));
  const now = new Map(after.map((p) => [keyOf(p), p]));
  return [
    ...after.flatMap((p): Change[] => {
      const old = was.get(keyOf(p));
      if (!old) return p.text ? [{ sign: "+", after: p }] : [];
      return old.text.trimEnd() === p.text.trimEnd() ? [] : [{ sign: "~", before: old, after: p }];
    }),
    ...before.flatMap((p): Change[] => (now.has(keyOf(p)) || !p.text ? [] : [{ sign: "-", before: p }])),
  ];
}

const labelOf = (kind: Part["kind"]) => (kind === "prose" ? "prose" : LISTS[kind].label);
const NAMED_MOST = 4;

function describe(before: Files, after: Files): string {
  if (FILES.every((f) => !before[f])) return "รุ่นแรก";
  const [a, b] = [partsOf(before), partsOf(after)];
  const changes = changesBetween(a.parts, b.parts);
  const groups = KINDS.flatMap((kind) => {
    const own = changes.filter((c) => partOf(c).kind === kind);
    if (!own.length) return [];
    const count = (sign: Change["sign"]) => own.filter((c) => c.sign === sign).length;
    const names = own.length <= NAMED_MOST ? own.map((c) => `${c.sign}${partOf(c).id}`).join(", ") : (["+", "~", "-"] as const).flatMap((s) => (count(s) ? [`${s}${count(s)}`] : [])).join(" ");
    return [`${labelOf(kind)} ${names}`];
  });
  return [...b.unreadable.map((f) => `${f} อ่านไม่ได้`), ...groups].join(" · ") || "เปลี่ยนแค่รูปแบบไฟล์";
}

const isRepeated = (parts: Part[], part: Part) => {
  const name = part.id.replace(/ #\d+$/, "");
  return parts.some((p) => p.kind === part.kind && p.id === `${name} #2`);
};

const short = (hash: string) => hash.slice(0, 7);
const when = (at: string) => new Date(at).toLocaleString("sv-SE").slice(0, 16);
const LOG = "ดูรุ่นที่มีด้วย bun twin.ts identity log";

export async function log(): Promise<string> {
  const { versions, at } = await history();
  if (!versions.length) return "ยังไม่มีรุ่นที่เก็บไว้: รอบสำรองรายชั่วโมงจะเก็บรุ่นแรกให้";
  const empty = filesOf(() => null);
  return versions
    .map((v, i) => {
      const before = at.get(v.parents[0] ?? "") ?? empty;
      const twin = isSame(before, v.files) ? versions.slice(i + 1).find((older) => isSame(older.files, v.files)) : undefined;
      const change = twin ? `ตัวตนเดียวกับ ${short(twin.hash)}` : `${v.parents.length > 1 ? "รวมจาก 2 เครื่อง · " : ""}${describe(before, v.files)}`;
      const reason = [...(v.name ? [v.name] : []), change].join(" · ");
      const prose = v.files[PROSE];
      return `${when(v.at)} · ${short(v.hash)} · ${reason}${prose ? ` · ${textOf(prose).length.toLocaleString()} ตัวอักษร` : ""}`;
    })
    .join("\n");
}

function find(versions: Version[], ref: string): Version {
  const wanted = ref.toLowerCase();
  const found = /^[0-9a-f]{4,40}$/.test(wanted) ? versions.filter((v) => v.hash.startsWith(wanted)) : [];
  if (found.length === 1) return found[0]!;
  throw new Error(found.length ? `${ref} ตรงกับหลายรุ่น: ${found.map((v) => v.hash.slice(0, 12)).join(", ")}` : `ไม่มีรุ่น ${ref}: ${LOG}`);
}

const shown = (value: unknown) => (value === undefined ? "(ไม่มี)" : typeof value === "string" ? value : JSON.stringify(value));

function detail(c: Change): string[] {
  const part = partOf(c);
  if (part.kind === "prose") {
    const lines = (p: Part) => p.text.split("\n").map((l) => l.trimEnd()).filter(Boolean);
    const [was, now] = [c.sign === "+" ? [] : lines(c.before), c.sign === "-" ? [] : lines(c.after)];
    const gone = was.filter((l) => !now.includes(l)).map((l) => `    - ${l}`);
    const come = now.filter((l) => !was.includes(l)).map((l) => `    + ${l}`);
    return gone.length + come.length ? [...gone, ...come] : ["    สลับลำดับบรรทัด"];
  }
  const { loaded } = LISTS[part.kind];
  const isLoaded = (key: string) => loaded.some((l) => l === key);
  if (c.sign !== "~") return loaded.flatMap((key) => (part.entry[key] === undefined ? [] : [`    ${key}: ${shown(part.entry[key])}`]));
  if (c.before.kind === "prose" || c.after.kind === "prose") return [];
  const [was, now] = [c.before.entry, c.after.entry];
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => JSON.stringify(was[key]) !== JSON.stringify(now[key]));
  const quiet = keys.filter((key) => !isLoaded(key));
  return [...keys.filter(isLoaded).flatMap((key) => [`    ${key} เดิม: ${shown(was[key])}`, `    ${key} ใหม่: ${shown(now[key])}`]), ...(quiet.length ? [`    ส่วนที่ session ไม่ได้โหลดเปลี่ยนด้วย: ${quiet.join(", ")}`] : [])];
}

export async function diff(from: string, to?: string): Promise<string> {
  const { versions } = await history();
  const a = find(versions, from);
  const b = to ? find(versions, to) : null;
  const target = b?.files ?? live();
  const [before, after] = [partsOf(a.files), partsOf(target)];
  const changes = changesBetween(before.parts, after.parts);
  const title = (v: Version) => `${short(v.hash)} (${when(v.at)})`;
  return [
    `${title(a)} → ${b ? title(b) : "ที่ใช้อยู่ตอนนี้"}`,
    ...before.unreadable.map((f) => `⚠ ${f} ของ ${short(a.hash)} อ่านไม่ได้ จึงไม่ได้เทียบ`),
    ...after.unreadable.map((f) => `⚠ ${f} ของ${b ? ` ${short(b.hash)}` : "ที่ใช้อยู่"} อ่านไม่ได้ จึงไม่ได้เทียบ`),
    ...KINDS.flatMap((kind) => {
      const own = changes.filter((c) => partOf(c).kind === kind);
      return own.length ? ["", labelOf(kind), ...own.flatMap((c) => [`  ${c.sign} ${partOf(c).id}`, ...detail(c)])] : [];
    }),
    ...(changes.length ? [] : [isSame(a.files, target) ? "เหมือนกันทุกข้อ" : "ข้อความเหมือนกันทุกข้อ ต่างแค่ลำดับหรือรูปแบบไฟล์"]),
  ].join("\n");
}

const matches = (parts: Part[], name: string) => {
  const wanted = name.trim().toLowerCase();
  return parts.filter((p) => [p.id, p.title ?? p.id, keyOf(p)].some((n) => n.toLowerCase() === wanted));
};

function insertAt<T extends { id: string }>(current: T[], old: { id: string }[], id: string): number {
  const before = old.slice(0, old.findIndex((o) => o.id === id)).map((o) => o.id);
  return current.findLastIndex((c) => c.id === before.findLast((b) => current.some((x) => x.id === b))) + 1;
}

const withBlankLine = (text: string) => (!text || /\n\r?\n$/.test(text) ? text : `${text.trimEnd()}\n\n`);

type Write = { file: File; bytes: Uint8Array<ArrayBuffer> };

function put(part: Part, old: Part[], now: Part[], files: Files): Write {
  const own = now.filter((p) => p.kind === part.kind);
  const has = own.findIndex((p) => p.id === part.id);
  const at = has < 0 ? insertAt(own, old.filter((p) => p.kind === part.kind), part.id) : has;
  if (part.kind === "prose") {
    const next = own.map((p) => p.text).toSpliced(at, has < 0 ? 0 : 1, part.text);
    const isLast = at === next.length - 1;
    return { file: PROSE, bytes: bytesOf(next.map((t, i) => (i === at - 1 || (i === at && !isLast) ? withBlankLine(t) : i === at ? `${t.trimEnd()}\n` : t)).join("")) };
  }
  const { file, key } = LISTS[part.kind];
  const entry = part.kind === "rule" ? { ...part.entry, confirmed: new Date().toLocaleDateString("sv-SE") } : part.entry;
  const bytes = files[file];
  const text = bytes ? textOf(bytes) : "";
  const top = text ? z.looseObject({}).parse(JSON.parse(text)) : {};
  const next = own.flatMap((p) => (p.kind === "prose" ? [] : [p.entry])).toSpliced(at, has < 0 ? 0 : 1, entry);
  return { file, bytes: bytesOf(`${JSON.stringify({ ...top, [key]: next }, null, text.match(/\n([ \t]+)\S/)?.[1] ?? 1)}\n`) };
}

function refuseBroken(files: Write[]) {
  const problems = files.flatMap(({ file, bytes }) => (file === PROSE ? (textOf(bytes).trim() ? [] : [`${PROSE} ว่าง`]) : problemsIn(file, textOf(bytes))));
  if (problems.length) throw new Error(`ย้อนแล้วไฟล์จะอ่านไม่ได้ จึงไม่ได้เขียนอะไร: ${problems.join(" · ")}`);
}

const LEFT_OUT = "session ไม่โหลด why: ถ้ามีข้อยกเว้นอยู่ในนี้ ให้ย้ายขึ้นไปในตัวข้อ";

function restorePart(version: Version, name: string, current: Files): { files: Write[]; what: string; notes: string[] } | null {
  const [old, now] = [partsOf(version.files), partsOf(current)];
  const found = matches(old.parts, name);
  if (found.length > 1) throw new Error(`${name} มีหลายที่ เลือกหนึ่ง: ${found.map(keyOf).join(", ")}`);
  const part = found[0];
  if (!part) {
    if (old.unreadable.length) throw new Error(`ไม่เจอ ${name} ในรุ่น ${short(version.hash)} และ ${old.unreadable.join(", ")} ของรุ่นนั้นอ่านไม่ได้: เลือกรุ่นอื่น`);
    const isNewer = matches(now.parts, name).length > 0;
    const known = old.parts.map((p) => (p.kind === "prose" ? `"${p.id}"` : p.id)).join(", ");
    throw new Error(isNewer ? `${name} เพิ่มเข้ามาหลังรุ่น ${short(version.hash)} จึงไม่มีอะไรให้ย้อน · ถ้าไม่ต้องการแล้วให้ลบผ่าน improve` : `ไม่มี ${name} ในรุ่น ${short(version.hash)} · มี: ${known}`);
  }
  if (part.kind !== "prose" && now.unreadable.includes(LISTS[part.kind].file)) throw new Error(`${LISTS[part.kind].file} ที่ใช้อยู่อ่านไม่ได้ จึงย้อนทีละข้อไม่ได้: แก้ไฟล์นั้นก่อน หรือย้อนทั้งฉบับด้วย --all`);
  if (part.kind === "prose" && !current[PROSE]) throw new Error(`ไม่มี ${PROSE} ที่ใช้อยู่ให้ใส่หัวข้อกลับเข้าไป: ย้อนทั้งฉบับด้วย --all`);
  if (isRepeated([...old.parts, ...now.parts], part)) throw new Error(`มี ${labelOf(part.kind)} ชื่อ ${name} มากกว่าหนึ่งที่ จึงบอกไม่ได้ว่าจะทับอันไหน: แก้ชื่อให้ไม่ซ้ำก่อน หรือย้อนทั้งฉบับด้วย --all`);
  if (now.parts.some((p) => keyOf(p) === keyOf(part) && p.text.trimEnd() === part.text.trimEnd())) return null;
  const notes = part.kind !== "prose" && part.entry["why"] !== undefined ? [`why ของ ${part.id}: ${shown(part.entry["why"])}`, LEFT_OUT] : [];
  return { files: [put(part, old.parts, now.parts, current)], what: part.id, notes };
}

export type Restored = { state: "restored"; lines: string[] } | { state: "same" } | { state: "unsure"; lines: string[] };

export const restore = (ref: string, target: { part: string } | { all: true; isSure: boolean }): Promise<Restored> =>
  withSave(async (saveHere) => {
    const version = find((await history()).versions, ref);
    const from = `${when(version.at).slice(0, 10)} (${short(version.hash)})`;
    const now = live();
    const plan = (() => {
      if ("part" in target) return restorePart(version, target.part, now);
      const missing = FILES.filter((f) => !version.files[f]);
      if (missing.length) throw new Error(`รุ่น ${short(version.hash)} ไม่มี ${missing.join(", ")} จึงย้อนทั้งฉบับไม่ได้: ย้อนทีละข้อแทน`);
      if (isSame(version.files, now)) return null;
      const files = FILES.flatMap((file) => (version.files[file] ? [{ file, bytes: version.files[file] }] : []));
      return { files, what: "ทั้งฉบับ", notes: [LEFT_OUT] };
    })();
    if (!plan || plan.files.every(({ file, bytes }) => sameBytes(now[file], bytes))) return { state: "same" };
    refuseBroken(plan.files);
    if ("all" in target && !target.isSure) {
      const current = partsOf(now);
      const added = changesBetween(partsOf(version.files).parts, current.parts).filter((c) => c.sign === "+");
      const lost = [...added.map((c) => `- ${labelOf(partOf(c).kind)}: ${partOf(c).id}`), ...current.unreadable.map((f) => `- ${f}: อ่านไม่ได้ จึงบอกไม่ได้ว่ามีข้อไหนเพิ่มมา`)];
      if (lost.length) return { state: "unsure", lines: lost };
    }
    await saveHere();
    if (!isSame(now, live())) throw new Error("มีคนแก้ไฟล์ตัวตนระหว่างย้อน จึงไม่ได้เขียนทับ: รันคำสั่งเดิมอีกครั้ง");
    for (const { file, bytes } of plan.files) writeFile(inBackup(file), "100644", bytes);
    const reason = `ย้อน ${plan.what} จาก ${from}`;
    try {
      return { state: "restored", lines: [`${reason} แล้ว · เก็บเป็นรุ่น ${short(await saveHere(reason))}`, ...plan.notes] };
    } catch (e) {
      return { state: "restored", lines: [`${reason} แล้ว แต่ยังเก็บเป็นรุ่นไม่ได้ (${e instanceof Error ? e.message : String(e)}): รอบสำรองรายชั่วโมงจะเก็บให้`, ...plan.notes] };
    }
  });

const HOOK_WAIT_MS = 15_000;

export const keepVersion = (reason: string): Promise<string | null> =>
  withSave(async (saveHere) => {
    const now = live();
    if (!now[PROSE]) return null;
    const last = (await history()).versions.find((v) => v.name !== null);
    return last && isSame(last.files, now) ? null : short(await saveHere(reason));
  }, HOOK_WAIT_MS);
