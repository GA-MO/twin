import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { BACKUP_REF, git, must, UNNAMED, withSave, writeFile } from "./backup.ts";
import { HEADINGS, problemsIn } from "./identity.ts";
import { lang, tr } from "./lang.ts";
import { ROOT } from "./profile.ts";

const Entry = z.looseObject({ id: z.string().min(1) });
type Entry = z.infer<typeof Entry>;

const OF_A_MOD = /^(pages|looks)\//;

const LISTS = {
  rule: { file: "rules.json", key: "rules", label: { th: HEADINGS.th.rules, en: HEADINGS.en.rules }, loaded: ["rule", "status"] },
  redline: { file: "red-lines.json", key: "redLines", label: { th: "เส้นห้าม", en: HEADINGS.en.redLines }, loaded: ["never"] },
  autonomy: { file: "autonomy.json", key: "categories", label: { th: HEADINGS.th.autonomy, en: HEADINGS.en.autonomy }, loaded: ["name", "level", "criteria", "ceiling"] },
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

export async function readBlobs(names: string[]): Promise<(Uint8Array<ArrayBuffer> | null)[]> {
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
    const said = subject.join("\t");
    const name = UNNAMED.test(said) || OF_A_MOD.test(said) ? null : said;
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

const labelOf = (kind: Part["kind"]) => (kind === "prose" ? "prose" : LISTS[kind].label[lang()]);
const NAMED_MOST = 4;

function describe(before: Files, after: Files): string {
  if (FILES.every((f) => !before[f])) return tr("รุ่นแรก", "first version");
  const [a, b] = [partsOf(before), partsOf(after)];
  const changes = changesBetween(a.parts, b.parts);
  const groups = KINDS.flatMap((kind) => {
    const own = changes.filter((c) => partOf(c).kind === kind);
    if (!own.length) return [];
    const count = (sign: Change["sign"]) => own.filter((c) => c.sign === sign).length;
    const names = own.length <= NAMED_MOST ? own.map((c) => `${c.sign}${partOf(c).id}`).join(", ") : (["+", "~", "-"] as const).flatMap((s) => (count(s) ? [`${s}${count(s)}`] : [])).join(" ");
    return [`${labelOf(kind)} ${names}`];
  });
  return [...b.unreadable.map((f) => tr(`${f} อ่านไม่ได้`, `${f} cannot be read`)), ...groups].join(" · ") || tr("เปลี่ยนแค่รูปแบบไฟล์", "only the file format changed");
}

const isRepeated = (parts: Part[], part: Part) => {
  const name = part.id.replace(/ #\d+$/, "");
  return parts.some((p) => p.kind === part.kind && p.id === `${name} #2`);
};

export const shortHash = (hash: string) => hash.slice(0, 7);
export const whenOf = (at: string) => new Date(at).toLocaleString("sv-SE").slice(0, 16);

export async function log(): Promise<string> {
  const { versions, at } = await history();
  if (!versions.length) return tr("ยังไม่มีรุ่นที่เก็บไว้: รอบสำรองรายชั่วโมงจะเก็บรุ่นแรกให้", "no version kept yet: the hourly backup will keep the first one");
  const empty = filesOf(() => null);
  return versions
    .map((v, i) => {
      const before = at.get(v.parents[0] ?? "") ?? empty;
      const twin = isSame(before, v.files) ? versions.slice(i + 1).find((older) => isSame(older.files, v.files)) : undefined;
      const change = twin ? tr(`ตัวตนเดียวกับ ${shortHash(twin.hash)}`, `the same identity as ${shortHash(twin.hash)}`) : `${v.parents.length > 1 ? tr("รวมจาก 2 เครื่อง · ", "merged from 2 computers · ") : ""}${describe(before, v.files)}`;
      const reason = [...(v.name ? [v.name] : []), change].join(" · ");
      const prose = v.files[PROSE];
      return `${whenOf(v.at)} · ${shortHash(v.hash)} · ${reason}${prose ? ` · ${textOf(prose).length.toLocaleString()} ${tr("ตัวอักษร", "characters")}` : ""}`;
    })
    .join("\n");
}

export function findVersion<T extends { hash: string }>(versions: T[], ref: string, see = "bun twin.ts identity log"): T {
  const wanted = ref.toLowerCase();
  const found = /^[0-9a-f]{4,40}$/.test(wanted) ? versions.filter((v) => v.hash.startsWith(wanted)) : [];
  if (found.length === 1) return found[0]!;
  const names = found.map((v) => v.hash.slice(0, 12)).join(", ");
  throw new Error(found.length ? tr(`${ref} ตรงกับหลายรุ่น: ${names}`, `${ref} matches more than one version: ${names}`) : tr(`ไม่มีรุ่น ${ref}: ดูรุ่นที่มีด้วย ${see}`, `there is no version ${ref}: see them with ${see}`));
}

const shown = (value: unknown) => (value === undefined ? tr("(ไม่มี)", "(none)") : typeof value === "string" ? value : JSON.stringify(value));

function detail(c: Change): string[] {
  const part = partOf(c);
  if (part.kind === "prose") {
    const lines = (p: Part) => p.text.split("\n").map((l) => l.trimEnd()).filter(Boolean);
    const [was, now] = [c.sign === "+" ? [] : lines(c.before), c.sign === "-" ? [] : lines(c.after)];
    const gone = was.filter((l) => !now.includes(l)).map((l) => `    - ${l}`);
    const come = now.filter((l) => !was.includes(l)).map((l) => `    + ${l}`);
    return gone.length + come.length ? [...gone, ...come] : [tr("    สลับลำดับบรรทัด", "    the lines are in another order")];
  }
  const { loaded } = LISTS[part.kind];
  const isLoaded = (key: string) => loaded.some((l) => l === key);
  if (c.sign !== "~") return loaded.flatMap((key) => (part.entry[key] === undefined ? [] : [`    ${key}: ${shown(part.entry[key])}`]));
  if (c.before.kind === "prose" || c.after.kind === "prose") return [];
  const [was, now] = [c.before.entry, c.after.entry];
  const keys = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((key) => JSON.stringify(was[key]) !== JSON.stringify(now[key]));
  const quiet = keys.filter((key) => !isLoaded(key));
  return [...keys.filter(isLoaded).flatMap((key) => [tr(`    ${key} เดิม: ${shown(was[key])}`, `    ${key} before: ${shown(was[key])}`), tr(`    ${key} ใหม่: ${shown(now[key])}`, `    ${key} after: ${shown(now[key])}`)]), ...(quiet.length ? [tr(`    ส่วนที่ session ไม่ได้โหลดเปลี่ยนด้วย: ${quiet.join(", ")}`, `    also changed, but sessions do not load it: ${quiet.join(", ")}`)] : [])];
}

export async function diff(from: string, to?: string): Promise<string> {
  const { versions } = await history();
  const a = findVersion(versions, from);
  const b = to ? findVersion(versions, to) : null;
  const target = b?.files ?? live();
  const [before, after] = [partsOf(a.files), partsOf(target)];
  const changes = changesBetween(before.parts, after.parts);
  const title = (v: Version) => `${shortHash(v.hash)} (${whenOf(v.at)})`;
  return [
    `${title(a)} → ${b ? title(b) : tr("ที่ใช้อยู่ตอนนี้", "the one in use now")}`,
    ...before.unreadable.map((f) => tr(`⚠ ${f} ของ ${shortHash(a.hash)} อ่านไม่ได้ จึงไม่ได้เทียบ`, `⚠ ${f} of ${shortHash(a.hash)} cannot be read, so it was not compared`)),
    ...after.unreadable.map((f) => tr(`⚠ ${f} ของ${b ? ` ${shortHash(b.hash)}` : "ที่ใช้อยู่"} อ่านไม่ได้ จึงไม่ได้เทียบ`, `⚠ ${f} ${b ? `of ${shortHash(b.hash)}` : "in use"} cannot be read, so it was not compared`)),
    ...KINDS.flatMap((kind) => {
      const own = changes.filter((c) => partOf(c).kind === kind);
      return own.length ? ["", labelOf(kind), ...own.flatMap((c) => [`  ${c.sign} ${partOf(c).id}`, ...detail(c)])] : [];
    }),
    ...(changes.length ? [] : [isSame(a.files, target) ? tr("เหมือนกันทุกข้อ", "everything is the same") : tr("ข้อความเหมือนกันทุกข้อ ต่างแค่ลำดับหรือรูปแบบไฟล์", "the text is the same; only the order or the file format differs")]),
  ].join("\n");
}

const matches = (parts: Part[], name: string) => {
  const wanted = name.trim().toLowerCase();
  const labelled = (p: Part) => (p.kind === "prose" ? [] : Object.values(LISTS[p.kind].label).flatMap((label) => [`${label}:${p.id}`, `${label}: ${p.id}`]));
  return parts.filter((p) => [p.id, p.title ?? p.id, keyOf(p), ...labelled(p)].some((n) => n.toLowerCase() === wanted));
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
  const problems = files.flatMap(({ file, bytes }) => (file === PROSE ? (textOf(bytes).trim() ? [] : [tr(`${PROSE} ว่าง`, `${PROSE} is empty`)]) : problemsIn(file, textOf(bytes))));
  if (problems.length) throw new Error(tr(`ย้อนแล้วไฟล์จะอ่านไม่ได้ จึงไม่ได้เขียนอะไร: ${problems.join(" · ")}`, `the restored files could not be read, so nothing was written: ${problems.join(" · ")}`));
}

const leftOut = () => tr("session ไม่โหลด why: ถ้ามีข้อยกเว้นอยู่ในนี้ ให้ย้ายขึ้นไปในตัวข้อ", "sessions do not load why: if it holds an exception, move that up into the item itself");

function restorePart(version: Version, name: string, current: Files): { files: Write[]; what: string; notes: string[] } | null {
  const [old, now] = [partsOf(version.files), partsOf(current)];
  const found = matches(old.parts, name);
  if (found.length > 1) throw new Error(tr(`${name} มีหลายที่ เลือกหนึ่ง: ${found.map(keyOf).join(", ")}`, `${name} is in more than one place, pick one: ${found.map(keyOf).join(", ")}`));
  const part = found[0];
  if (!part) {
    if (old.unreadable.length) throw new Error(tr(`ไม่เจอ ${name} ในรุ่น ${shortHash(version.hash)} และ ${old.unreadable.join(", ")} ของรุ่นนั้นอ่านไม่ได้: เลือกรุ่นอื่น`, `${name} is not found in version ${shortHash(version.hash)}, and ${old.unreadable.join(", ")} of that version cannot be read: pick another version`));
    const isNewer = matches(now.parts, name).length > 0;
    const known = old.parts.map((p) => (p.kind === "prose" ? `"${p.id}"` : p.id)).join(", ");
    throw new Error(isNewer ? tr(`${name} เพิ่มเข้ามาหลังรุ่น ${shortHash(version.hash)} จึงไม่มีอะไรให้ย้อน · ถ้าไม่ต้องการแล้วให้ลบผ่าน improve`, `${name} was added after version ${shortHash(version.hash)}, so there is nothing to restore · to drop it, use improve`) : tr(`ไม่มี ${name} ในรุ่น ${shortHash(version.hash)} · มี: ${known}`, `there is no ${name} in version ${shortHash(version.hash)} · it has: ${known}`));
  }
  if (part.kind !== "prose" && now.unreadable.includes(LISTS[part.kind].file)) throw new Error(tr(`${LISTS[part.kind].file} ที่ใช้อยู่อ่านไม่ได้ จึงย้อนทีละข้อไม่ได้: แก้ไฟล์นั้นก่อน หรือย้อนทั้งฉบับด้วย --all`, `the ${LISTS[part.kind].file} in use cannot be read, so one item cannot be restored: fix that file first, or restore everything with --all`));
  if (part.kind === "prose" && !current[PROSE]) throw new Error(tr(`ไม่มี ${PROSE} ที่ใช้อยู่ให้ใส่หัวข้อกลับเข้าไป: ย้อนทั้งฉบับด้วย --all`, `there is no ${PROSE} in use to put the section back into: restore everything with --all`));
  if (isRepeated([...old.parts, ...now.parts], part)) throw new Error(tr(`มี ${labelOf(part.kind)} ชื่อ ${name} มากกว่าหนึ่งที่ จึงบอกไม่ได้ว่าจะทับอันไหน: แก้ชื่อให้ไม่ซ้ำก่อน หรือย้อนทั้งฉบับด้วย --all`, `${name} is in "${labelOf(part.kind)}" more than once, so it is unclear which one to replace: give them different names first, or restore everything with --all`));
  if (now.parts.some((p) => keyOf(p) === keyOf(part) && p.text.trimEnd() === part.text.trimEnd())) return null;
  const notes = part.kind !== "prose" && part.entry["why"] !== undefined ? [tr(`why ของ ${part.id}: ${shown(part.entry["why"])}`, `why of ${part.id}: ${shown(part.entry["why"])}`), leftOut()] : [];
  return { files: [put(part, old.parts, now.parts, current)], what: part.id, notes };
}

export type Restored = { state: "restored"; lines: string[] } | { state: "same" } | { state: "unsure"; lines: string[] };

export const restore = (ref: string, target: { part: string } | { all: true; isSure: boolean }): Promise<Restored> =>
  withSave(async (saveHere) => {
    const version = findVersion((await history()).versions, ref);
    const from = `${whenOf(version.at).slice(0, 10)} (${shortHash(version.hash)})`;
    const now = live();
    const plan = (() => {
      if ("part" in target) return restorePart(version, target.part, now);
      const missing = FILES.filter((f) => !version.files[f]);
      if (missing.length) throw new Error(tr(`รุ่น ${shortHash(version.hash)} ไม่มี ${missing.join(", ")} จึงย้อนทั้งฉบับไม่ได้: ย้อนทีละข้อแทน`, `version ${shortHash(version.hash)} has no ${missing.join(", ")}, so it cannot be restored whole: restore one item at a time instead`));
      if (isSame(version.files, now)) return null;
      const files = FILES.flatMap((file) => (version.files[file] ? [{ file, bytes: version.files[file] }] : []));
      return { files, what: tr("ทั้งฉบับ", "everything"), notes: [leftOut()] };
    })();
    if (!plan || plan.files.every(({ file, bytes }) => sameBytes(now[file], bytes))) return { state: "same" };
    refuseBroken(plan.files);
    if ("all" in target && !target.isSure) {
      const current = partsOf(now);
      const added = changesBetween(partsOf(version.files).parts, current.parts).filter((c) => c.sign === "+");
      const lost = [...added.map((c) => `- ${labelOf(partOf(c).kind)}: ${partOf(c).id}`), ...current.unreadable.map((f) => tr(`- ${f}: อ่านไม่ได้ จึงบอกไม่ได้ว่ามีข้อไหนเพิ่มมา`, `- ${f}: cannot be read, so it is unknown what was added`))];
      if (lost.length) return { state: "unsure", lines: lost };
    }
    await saveHere();
    if (!isSame(now, live())) throw new Error(tr("มีคนแก้ไฟล์ตัวตนระหว่างย้อน จึงไม่ได้เขียนทับ: รันคำสั่งเดิมอีกครั้ง", "the identity files changed during the restore, so nothing was overwritten: run the same command again"));
    for (const { file, bytes } of plan.files) writeFile(inBackup(file), "100644", bytes);
    const reason = tr(`ย้อน ${plan.what} จาก ${from}`, `restored ${plan.what} from ${from}`);
    try {
      const saved = shortHash(await saveHere(reason));
      return { state: "restored", lines: [tr(`${reason} แล้ว · เก็บเป็นรุ่น ${saved}`, `${reason} · kept as version ${saved}`), ...plan.notes] };
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      return { state: "restored", lines: [tr(`${reason} แล้ว แต่ยังเก็บเป็นรุ่นไม่ได้ (${why}): รอบสำรองรายชั่วโมงจะเก็บให้`, `${reason}, but it could not be kept as a version yet (${why}): the hourly backup will keep it`), ...plan.notes] };
    }
  });

const HOOK_WAIT_MS = 15_000;

export const keepVersion = (reason: string): Promise<string | null> =>
  withSave(async (saveHere) => {
    const now = live();
    if (!now[PROSE]) return null;
    const last = (await history()).versions.find((v) => v.name !== null);
    return last && isSame(last.files, now) ? null : shortHash(await saveHere(reason));
  }, HOOK_WAIT_MS);
