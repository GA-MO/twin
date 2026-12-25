import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { z } from "zod";
import { modChild } from "./child.ts";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { type BadLook, ownLooks } from "./look-file.ts";
import { changeState, modOf, OPEN_DIR, type Pause, readJson, readState, writeJson } from "./mod-state.ts";
import { inside } from "./paths.ts";
import { PROFILE_DIR, READ_ROOT, ROOT } from "./profile.ts";
import { VERSION, versionOnDisk } from "./version.ts";

export const PAGES_DIR = join(PROFILE_DIR, "pages");
export const PAGE_NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const DRAFT = "draft-";
export const isDraft = (name: string) => name.startsWith(DRAFT);
const PAGES_FILE = join(OPEN_DIR, "pages.json");
const READ_TIMEOUT_MS = 20_000;
const FILES_MAX = 2_000;
const MANIFEST_FORMAT = 3;

const Name = z.string().regex(/^[\w-]{1,60}$/);
const HEADING = "# ";
export const isHeading = (item: string) => item.startsWith(HEADING);
const Items = z
  .array(z.union([Name, z.string().regex(/^# \S.{0,39}$/)]))
  .max(100)
  .refine((items) => new Set(items.filter(isHeading)).size === items.filter(isHeading).length, { error: () => tr("มีหัวข้อกลุ่มชื่อซ้ำกัน", "two groups have the same name") });
const Says = z.string().max(200);
export const Layout = z.object({
  layout: Items,
  options: z.record(Name, z.union([z.object({ widget: Name, says: Says }), z.object({ layout: Items, says: Says })])).default({}),
});
export type Layout = z.infer<typeof Layout>;
const Widgets = Layout.extend({ drawings: z.array(Name) });
export type Widgets = z.infer<typeof Widgets>;

export const isWidgetPage = (name: string) => existsSync(join(pageDir(name), "layout.js")) && !existsSync(join(pageDir(name), "index.html"));

export const Manifest = z.object({
  title: z.string(),
  uses: z.array(z.string()),
  can: z.array(z.string()),
  on: z.array(z.string()),
  sources: z.array(z.object({ name: z.string(), everyMinutes: z.number(), everySeconds: z.number().nullable(), timeoutSeconds: z.number(), isAsk: z.boolean() })),
  actions: z.array(z.object({ name: z.string(), label: z.string(), confirm: z.boolean() })),
  widgets: Widgets.nullable().default(null),
});
export type Manifest = z.infer<typeof Manifest>;

const Known = z.record(z.string(), z.object({ sign: z.string(), version: z.string(), worked: z.string().nullable(), manifest: Manifest.nullable(), why: z.string().nullable() }));
type Known = z.infer<typeof Known>;

export type PausedPage = { name: string; title: string; sign: string; manifest: Manifest | null; why: string; file: string; since: number; worked: string | null };
export type PageMod = { name: string; sign: string; manifest: Manifest };

export const pageDir = (name: string) => join(PAGES_DIR, name);
export const pageFile = (name: string) => join(pageDir(name), "page.ts");

export const pageFolders = () => (existsSync(PAGES_DIR) ? readdirSync(PAGES_DIR, { withFileTypes: true }).flatMap((d) => (d.isDirectory() && PAGE_NAME.test(d.name) ? [d.name] : [])).sort() : []);

const filesIn = (dir: string) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && !f.parentPath.includes("node_modules")).slice(0, FILES_MAX).map((f) => join(f.parentPath, f.name));

export function signOf(name: string): string {
  const dir = pageDir(name);
  if (!existsSync(dir)) return "";
  const files = filesIn(dir).filter((f) => !f.startsWith(join(dir, "store") + sep)).map((f) => {
    const { mtimeMs, size } = statSync(f);
    return `${f}:${mtimeMs}:${size}`;
  });
  return Bun.hash([VERSION, MANIFEST_FORMAT, ...files.sort()].join("\n")).toString(36);
}

let memory: { stamp: number; known: Known } | null = null;

function known(): Known {
  if (!existsSync(PAGES_FILE)) return memory?.known ?? {};
  const stamp = statSync(PAGES_FILE).mtimeMs;
  if (memory?.stamp !== stamp) memory = { stamp, known: readJson(PAGES_FILE, Known) ?? {} };
  return memory.known;
}

async function readManifest(name: string): Promise<{ manifest: Manifest | null; why: string | null }> {
  const { out, err, isLate } = await modChild(["read", name], READ_TIMEOUT_MS);
  if (isLate) return { manifest: null, why: tr(`${shown(pageFile(name))} โหลดนานเกิน ${READ_TIMEOUT_MS / 1000} วินาที`, `${shown(pageFile(name))} took longer than ${READ_TIMEOUT_MS / 1000} seconds to load`) };
  try {
    return { manifest: Manifest.parse(JSON.parse(out.split("\n").at(-1) ?? "")), why: null };
  } catch {
    return { manifest: null, why: err.split("\n").at(-1) || tr(`${shown(pageFile(name))} โหลดไม่ได้`, `${shown(pageFile(name))} cannot be loaded`) };
  }
}

let refreshing: Promise<boolean> | null = null;

async function refresh(): Promise<boolean> {
  const before = known();
  const names = pageFolders();
  if (!names.length && !Object.keys(before).length) return false;
  if (versionOnDisk() !== VERSION) return false;
  const { paused } = readState();
  let hasChanged = Object.keys(before).some((n) => !names.includes(n));
  const next: Known = {};
  await Promise.all(
    names.map(async (name) => {
      const sign = signOf(name);
      const old = before[name];
      if (old?.sign === sign) return void (next[name] = old);
      hasChanged = true;
      const isKnownGood = old !== undefined && old.version !== VERSION && old.manifest !== null && !paused[name];
      next[name] = { sign, version: VERSION, worked: isKnownGood ? old.version : (old?.worked ?? null), ...(await readManifest(name)) };
    }),
  );
  if (!hasChanged) return false;
  if (READ_ROOT !== null) memory = { stamp: memory?.stamp ?? 0, known: next };
  else writeJson(PAGES_FILE, next);
  if (READ_ROOT === null)
    await changeState((state) => {
      for (const [name, pause] of Object.entries(state.paused)) if (next[name]?.sign !== pause.sign) delete state.paused[name];
      for (const name of Object.keys(state.mods)) if (!next[name]) delete state.mods[name];
      state.asks = state.asks.filter((a) => next[a.page]);
      state.since = Object.fromEntries(names.flatMap((name) => (next[name]?.manifest ? [] : [[name, state.since[name] ?? Date.now()]])));
    });
  return true;
}

export function refreshPages(): Promise<boolean> {
  refreshing ??= refresh().finally(() => (refreshing = null));
  return refreshing;
}

function fileIn(name: string, why: string): string {
  const said = /\(([^()]+?)(?::\d+){0,2}\)$/.exec(why)?.[1];
  const file = said === undefined ? null : join(pageDir(name), said);
  return file !== null && filesIn(pageDir(name)).includes(file) ? file : pageFile(name);
}

const titleFor = (name: string) => name.charAt(0).toUpperCase() + name.slice(1).replaceAll("-", " ");

export function readPages(): { pages: PageMod[]; paused: PausedPage[] } {
  const all = known();
  if (!Object.keys(all).length) return { pages: [], paused: [] };
  const { paused, since } = readState();
  const pages: PageMod[] = [];
  const stopped: PausedPage[] = [];
  for (const [name, { manifest, why, sign, worked }] of Object.entries(all)) {
    const pause = paused[name];
    const base = { name, sign, manifest, title: manifest?.title ?? titleFor(name), file: shown(pageFile(name)), worked };
    if (!manifest) stopped.push({ ...base, why: why ?? "", since: since[name] ?? Date.now() });
    else if (pause?.sign === sign) stopped.push({ ...base, why: pause.why, file: shown(fileIn(name, pause.why)), since: pause.at });
    else pages.push({ name, sign, manifest });
  }
  return { pages, paused: stopped };
}

export const pageNamed = (name: string): PageMod | null => readPages().pages.find((p) => p.name === name) ?? null;

const WHY_MAX = 500;
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim().slice(0, WHY_MAX);

export const pausePage = (name: string, why: string): Promise<void> =>
  changeState((state) => {
    state.paused[name] ??= { why: oneLine(why), at: Date.now(), sign: known()[name]?.sign ?? signOf(name) } satisfies Pause;
  });

export const resumePage = (name: string): Promise<void> =>
  changeState((state) => {
    delete state.paused[name];
    const mod = modOf(state, name);
    mod.acts = [];
    mod.queue = mod.queue.map((w) => ({ ...w, tries: 0, triedAt: 0 }));
  });

export type PageSource = { id: string; page: string; source: string; title: string; everyMinutes: number; isLive: boolean; timeoutSeconds: number; isAsk: boolean; file: string };
export const isSource = (collector: string) => collector.includes(".");
export const isPageSource = (collector: string) => pageSources().some((s) => s.id === collector);
export const isAskSource = (collector: string) => pageSources().some((s) => s.id === collector && s.isAsk);

export const pageSources = (): PageSource[] =>
  readPages().pages.flatMap(({ name, manifest }) => manifest.sources.map((s) => ({ id: `${name}.${s.name}`, page: name, source: s.name, title: `${manifest.title}: ${s.name}`, everyMinutes: s.everyMinutes, isLive: s.everySeconds !== null, timeoutSeconds: s.timeoutSeconds, isAsk: s.isAsk, file: pageFile(name) })));

const SURFACE = ["lib/command.ts", "lib/collector.ts", "lib/page.ts", "lib/open/index.ts"];
export type OutsideImport = { file: string; line: number; imports: string };

const codeFiles = () => ["pages", "commands", "collectors"].map((d) => join(PROFILE_DIR, d)).filter(existsSync).flatMap(filesIn).filter((f) => /\.(ts|tsx|js|mjs)$/.test(f));
const specifiers = /(?:\bfrom\s*|\bimport\s*\(?\s*)["'](\.{1,2}\/[^"']+)["']/g;

export function outsideImports(): OutsideImport[] {
  return codeFiles().flatMap((file) => {
    const text = readFileSync(file, "utf8");
    return [...text.matchAll(specifiers)].flatMap((m) => {
      const target = resolve(dirname(file), m[1]!);
      if (!inside(ROOT, target) || inside(PROFILE_DIR, target)) return [];
      const rel = shown(target);
      return SURFACE.includes(rel) ? [] : [{ file: shown(file), line: text.slice(0, m.index).split("\n").length, imports: rel }];
    });
  });
}

export const badLooks = (): BadLook[] => ownLooks().bad;
