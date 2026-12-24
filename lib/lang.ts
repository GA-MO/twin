import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

export const LANGS = ["th", "en"] as const;
export type Lang = (typeof LANGS)[number];
const Lang = z.enum(LANGS);

const ROOT = process.env.TWIN_READ_ROOT ? resolve(process.env.TWIN_READ_ROOT) : dirname(import.meta.dir);
export const WRITES_FILE = "language";

const THAI = /\p{Script=Thai}/u;
const RECENT = 200;
const ENOUGH = 20;
const THAI_SHARE = 0.2;

export const langOf = (text: string): Lang => (THAI.test(text) ? "th" : "en");

export function langWritten(messages: string[]): Lang | null {
  const recent = messages.slice(-RECENT);
  if (recent.length < ENOUGH) return null;
  return recent.filter((m) => THAI.test(m)).length >= THAI_SHARE * recent.length ? "th" : "en";
}

export const localeLang = (locale: string): Lang => (/^th|[-_]TH\b/.test(locale) ? "th" : "en");

function systemLocale(): string {
  if (process.platform === "darwin") {
    const r = Bun.spawnSync(["defaults", "read", "-g", "AppleLocale"], { stderr: "ignore" });
    if (r.exitCode === 0) return r.stdout.toString().trim();
  }
  return process.env.LC_ALL || process.env.LANG || Intl.DateTimeFormat().resolvedOptions().locale;
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : "");

function chosen(): Lang | null {
  try {
    return z.object({ language: Lang }).parse(JSON.parse(read(join(ROOT, "profile/twin.json")))).language;
  } catch {
    return null;
  }
}

const written = (): Lang | null => Lang.safeParse(read(join(ROOT, "state/history", WRITES_FILE)).trim()).data ?? null;

let cached: Lang | null = null;

export function lang(): Lang {
  const set = Lang.safeParse(process.env.TWIN_LANG);
  if (set.success) return set.data;
  cached ??= chosen() ?? written() ?? localeLang(systemLocale());
  return cached;
}

export const tr = (th: string, en: string) => (lang() === "th" ? th : en);
