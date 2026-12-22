import { type Dirent, lstatSync, readdirSync, realpathSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { NOTES_DIR } from "../notes.ts";
import { SECURITY_HEADERS } from "./guard.ts";
import type { Media, MediaKind, NoteRow } from "./types.ts";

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
const SHRINKS = new Set([".png", ".jpg", ".jpeg", ".webp"]);
const SMALL_WIDTH = 440;

export const MEDIA_HEADERS = {
  ...SECURITY_HEADERS,
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; frame-ancestors 'none'; sandbox",
  "cache-control": "private, max-age=86400",
} as const;

const typeOf = (name: string) => TYPES[extname(name).toLowerCase()];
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

function filesIn(folder: string, under = ""): Media[] {
  return entries(join(folder, under)).flatMap((e): Media[] => {
    if (!isShown(e.name)) return [];
    const name = `${under}${e.name}`;
    if (e.isDirectory()) return filesIn(folder, `${name}/`);
    const kind = e.isFile() && typeOf(name)?.kind;
    const at = kind && statSync(join(folder, name), { throwIfNoEntry: false })?.mtimeMs;
    return kind && at ? [{ name, kind, at: Math.round(at) }] : [];
  });
}

const isTop = ({ name }: Media) => !name.includes("/");

export function attachedTo(note: string): Pick<NoteRow, "media" | "mediaStamp"> {
  const files = filesIn(folderOf(note));
  const media = { image: 0, video: 0, audio: 0 };
  for (const { kind } of files.filter(isTop)) media[kind]++;
  return { media, mediaStamp: files.length ? Bun.hash(files.map((f) => `${f.name}\0${f.at}`).sort().join("\0")).toString(36) : "" };
}

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function namesIn(text: string, names: string[], note: string): RegExp | null {
  const said = names.filter((n) => text.includes(n)).sort((a, b) => b.length - a.length);
  if (!said.length) return null;
  const folder = literal(note.replace(/\.md$/, ""));
  return new RegExp(`(?<![\\w/.-])(?:(?:notes/)?${folder}/)?(${said.map(literal).join("|")})(?![\\w/-]|\\.\\w)`, "g");
}

export function mediaOf(note: string, body: string): { media: Media[]; more: number } {
  const files = filesIn(folderOf(note)).sort((a, b) => byName(a.name, b.name));
  const nested = files.filter((f) => !isTop(f));
  const pattern = namesIn(body, nested.map((f) => f.name), note);
  const said = pattern ? new Set([...body.matchAll(pattern)].map((m) => m[1]!)) : new Set<string>();
  return { media: [...files.filter(isTop), ...nested.filter((f) => said.has(f.name))], more: nested.length - said.size };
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

export async function mediaResponse(note: string, parts: string[], isSmall: boolean): Promise<Response | null> {
  const path = safePath(note, parts);
  const found = path && typeOf(path);
  if (!path || !found) return null;
  const small = isSmall ? await shrink(path) : null;
  if (small) return new Response(small, { headers: { ...MEDIA_HEADERS, "content-type": "image/webp" } });
  return new Response(Bun.file(path), { headers: { ...MEDIA_HEADERS, "content-type": found.type } });
}
