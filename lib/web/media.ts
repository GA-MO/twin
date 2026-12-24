import { type Dirent, lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, relative, sep } from "node:path";
import { NOTES_DIR } from "../notes.ts";
import { SECURITY_HEADERS } from "./guard.ts";
import { readSheet } from "./sheet.ts";
import type { Doc, Media, MediaKind, NoteRow, Sheet } from "./types.ts";

const TYPES: Record<string, { kind: MediaKind; type: string }> = {
  ".png": { kind: "image", type: "image/png" },
  ".jpg": { kind: "image", type: "image/jpeg" },
  ".jpeg": { kind: "image", type: "image/jpeg" },
  ".webp": { kind: "image", type: "image/webp" },
  ".gif": { kind: "image", type: "image/gif" },
  ".avif": { kind: "image", type: "image/avif" },
  ".svg": { kind: "image", type: "image/svg+xml" },
  ".mp4": { kind: "video", type: "video/mp4" },
  ".mov": { kind: "video", type: "video/quicktime" },
  ".webm": { kind: "video", type: "video/webm" },
  ".mp3": { kind: "audio", type: "audio/mpeg" },
  ".m4a": { kind: "audio", type: "audio/mp4" },
  ".wav": { kind: "audio", type: "audio/wav" },
};
const DOCS: Record<string, Doc["kind"]> = { ".pdf": "pdf", ".html": "html", ".htm": "html", ".csv": "csv" };
const SHRINKS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const SMALL_WIDTH = 440;

export const MEDIA_HEADERS = {
  ...SECURITY_HEADERS,
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; sandbox",
  "cache-control": "private, max-age=86400",
} as const;

const PDF_HEADERS = { ...MEDIA_HEADERS, "content-security-policy": "default-src 'none'; frame-ancestors 'none'" } as const;
const SHEET_MAX = 5 * 1024 * 1024;

const typeOf = (name: string) => TYPES[extname(name).toLowerCase()];
const docOf = (name: string) => DOCS[extname(name).toLowerCase()];
const folderOf = (note: string) => join(NOTES_DIR, note.replace(/\.md$/, ""));
const byName = new Intl.Collator("en", { numeric: true }).compare;
const isShown = (name: string) => !name.startsWith(".") && name !== "node_modules";

function entries(folder: string): Dirent[] {
  try {
    return lstatSync(folder).isDirectory() ? readdirSync(folder, { withFileTypes: true }) : [];
  } catch {
    return [];
  }
}

type Found = { name: string; at: number; size: number };

function filesIn(folder: string, under = ""): Found[] {
  return entries(join(folder, under)).flatMap((e): Found[] => {
    if (!isShown(e.name)) return [];
    const name = `${under}${e.name}`;
    if (e.isDirectory()) return filesIn(folder, `${name}/`);
    if (!e.isFile() || !(typeOf(name) || docOf(name))) return [];
    const stat = statSync(join(folder, name), { throwIfNoEntry: false });
    return stat ? [{ name, at: Math.round(stat.mtimeMs), size: stat.size }] : [];
  });
}

const mediaIn = (files: Found[]): Omit<Media, "isPlaced">[] =>
  files.flatMap(({ name, at }) => {
    const kind = typeOf(name)?.kind;
    return kind ? [{ name, kind, at }] : [];
  });

const docsIn = (files: Found[]): Doc[] =>
  files.flatMap(({ name, at, size }) => {
    const kind = docOf(name);
    return kind ? [{ name, kind, at, size }] : [];
  });

const isTop = ({ name }: { name: string }) => !name.includes("/");

export function attachedTo(note: string): Pick<NoteRow, "media" | "mediaStamp"> {
  const files = filesIn(folderOf(note));
  const media = { image: 0, video: 0, audio: 0 };
  for (const { kind } of mediaIn(files).filter(isTop)) media[kind]++;
  return { media, mediaStamp: files.length ? Bun.hash(files.map((f) => `${f.name}\0${f.at}`).sort().join("\0")).toString(36) : "" };
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function namesIn(text: string, names: string[], note: string): RegExp | null {
  const said = names.filter((n) => text.includes(n)).sort((a, b) => b.length - a.length);
  if (!said.length) return null;
  const folder = literal(note.replace(/\.md$/, ""));
  return new RegExp(`(?<![\\w/.-])(?:(?:notes/)?${folder}/)?(${said.map(literal).join("|")})(?![\\w/-]|\\.\\w)`, "g");
}

const PLACED = /!\[[^\]\n]*\]\(<?([^)>\n]+?)>?\)/g;

export function ownName(named: string, note: string): string {
  const stem = note.replace(/\.md$/, "");
  const path = (() => {
    try {
      return decodeURI(named);
    } catch {
      return named;
    }
  })().replace(/^(\.\/)?(notes\/)?/, "");
  return path.startsWith(`${stem}/`) ? path.slice(stem.length + 1) : path;
}

export function mediaOf(note: string, body: string): { media: Media[]; more: number; docs: Doc[] } {
  const files = filesIn(folderOf(note)).sort((a, b) => byName(a.name, b.name));
  const nested = files.filter((f) => !isTop(f));
  const pattern = namesIn(body, nested.map((f) => f.name), note);
  const placed = new Set([...body.matchAll(PLACED)].map((m) => ownName(m[1]!, note)));
  const said = new Set([...(pattern ? [...body.matchAll(pattern)].map((m) => m[1]!) : []), ...placed]);
  const shown = [...files.filter(isTop), ...nested.filter((f) => said.has(f.name))];
  const media = mediaIn(shown).map((m) => ({ ...m, isPlaced: placed.has(m.name) }));
  return { media, more: mediaIn(files).length - media.length, docs: docsIn(shown) };
}

function safePath(note: string, parts: string[]): string | null {
  if (!/^[^/\\]+\.md$/.test(note) || !parts.length || parts.some((p) => !p || /[/\\\0]/.test(p))) return null;
  try {
    const notes = realpathSync(NOTES_DIR);
    if (!statSync(join(notes, note)).isFile()) return null;
    const folder = join(notes, note.replace(/\.md$/, ""));
    const path = realpathSync(join(folder, ...parts));
    return relative(folder, path).split(sep).every(isShown) && statSync(path).isFile() ? path : null;
  } catch {
    return null;
  }
}

async function shrink(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (typeof Bun.Image === "undefined" || !SHRINKS.has(extname(path).toLowerCase())) return null;
  try {
    return new Uint8Array(await new Bun.Image(path).resize(SMALL_WIDTH, undefined, { withoutEnlargement: true }).webp({ quality: 80 }).bytes());
  } catch {
    return null;
  }
}

const COVER_WIDTH = 800;
const covers = new Map<string, Promise<Uint8Array<ArrayBuffer> | null>>();

async function drawCover(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const dir = mkdtempSync(join(tmpdir(), "twin-cover-"));
  try {
    const out = join(dir, "cover.png");
    const run = Bun.spawn(["/usr/bin/sips", "-s", "format", "png", "--resampleWidth", String(COVER_WIDTH), path, "--out", out], { stdout: "ignore", stderr: "ignore", timeout: 10_000 });
    return (await run.exited) === 0 ? new Uint8Array(await Bun.file(out).arrayBuffer()) : null;
  } catch {
    return null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function coverOf(path: string): Promise<Uint8Array<ArrayBuffer> | null> {
  if (process.platform !== "darwin") return Promise.resolve(null);
  const key = `${path}\0${statSync(path).mtimeMs}`;
  const made = covers.get(key) ?? drawCover(path);
  covers.set(key, made);
  void made.then((cover) => cover ?? covers.delete(key));
  return made;
}

export async function mediaResponse(note: string, parts: string[], isSmall: boolean): Promise<Response | null> {
  const path = safePath(note, parts);
  if (!path) return null;
  const doc = docOf(path);
  if (doc === "html") return new Response(Bun.file(path), { headers: { ...MEDIA_HEADERS, "content-type": "text/html; charset=utf-8" } });
  if (doc === "pdf" && !isSmall) return new Response(Bun.file(path), { headers: { ...PDF_HEADERS, "content-type": "application/pdf" } });
  if (doc === "pdf") {
    const cover = await coverOf(path);
    return cover && new Response(cover, { headers: { ...MEDIA_HEADERS, "content-type": "image/png" } });
  }
  const found = typeOf(path);
  if (!found) return null;
  const small = isSmall ? await shrink(path) : null;
  if (small) return new Response(small, { headers: { ...MEDIA_HEADERS, "content-type": "image/webp" } });
  return new Response(Bun.file(path), { headers: { ...MEDIA_HEADERS, "content-type": found.type } });
}

export async function sheetOf(note: string, parts: string[]): Promise<Sheet | null> {
  const path = safePath(note, parts);
  if (!path || docOf(path) !== "csv") return null;
  if (statSync(path).size > SHEET_MAX) return { rows: [], of: 0, isTooLarge: true };
  return readSheet(await Bun.file(path).text());
}
