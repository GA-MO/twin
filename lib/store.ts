import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Outcome } from "./actions.ts";
import { Arranged } from "./arranged.ts";
import { writeJson } from "./mod-state.ts";
import { DRAFT, pageDir, pageFile } from "./mods.ts";
import { placesIn } from "./order-merge.ts";
import { whenChanged } from "./store-parts.ts";
import { ARRANGED, keyProblem, sizeProblem, STORE_BYTES, STORE_KEYS, valueProblem } from "./store-value.ts";

export type Changes = { set: Record<string, unknown>; gone: string[] };

const FORMAT = 1;
export const Kept = z.looseObject({ twin: z.number(), at: z.number(), value: z.json(), when: z.record(z.string(), z.number()).optional().catch(undefined) });

const storeDir = (page: string) => join(pageDir(page), "store");
const fileOf = (page: string, key: string) => join(storeDir(page), `${key}.json`);
const bytesOf = (text: string) => Buffer.byteLength(text);

export const storeKeys = (page: string): string[] => (existsSync(storeDir(page)) ? readdirSync(storeDir(page)).flatMap((f) => (f.endsWith(".json") && keyProblem(f.slice(0, -5)) === null ? [f.slice(0, -5)] : [])) : []);

export const storeSign = (page: string): string =>
  storeKeys(page)
    .map((key) => {
      const { mtimeMs, size } = statSync(fileOf(page, key));
      return `${key}:${mtimeMs}:${size}`;
    })
    .join("\n");

export function readKept(page: string, key: string): Pick<z.infer<typeof Kept>, "value" | "when"> | null {
  if (keyProblem(key) !== null || !existsSync(fileOf(page, key))) return null;
  try {
    const raw = z.json().parse(JSON.parse(readFileSync(fileOf(page, key), "utf8")));
    return Kept.safeParse(raw).data ?? { value: raw };
  } catch {
    return null;
  }
}
export const getStored = (page: string, key: string): unknown => readKept(page, key)?.value;

export const readStore = (page: string): Map<string, unknown> => new Map(storeKeys(page).flatMap((key) => {
  const value = getStored(page, key);
  return value === undefined ? [] : [[key, value] as const];
}));

function put(page: string, key: string, value: unknown): string | null {
  const problem = keyProblem(key) ?? valueProblem(value);
  if (problem) return problem;
  if (!existsSync(pageFile(page))) return "This page is gone.";
  const text = JSON.stringify(value);
  const tooBig = sizeProblem(key, text);
  if (tooBig) return tooBig;
  const others = storeKeys(page).filter((k) => k !== key);
  if (others.length >= STORE_KEYS) return `This page remembers ${STORE_KEYS} keys already, which is the most it may.`;
  if (others.reduce((sum, k) => sum + statSync(fileOf(page, k)).size, bytesOf(text)) > STORE_BYTES) return "This page remembers 1 MB already, which is the most it may.";
  const at = Date.now(), before = readKept(page, key), arranged = key === ARRANGED ? Arranged.safeParse(value).data : undefined;
  const parts = arranged ? placesIn(Arranged.safeParse(before?.value).data, arranged) : { was: before?.value, now: z.json().parse(JSON.parse(text)) };
  const when = whenChanged(parts.was, parts.now, before?.when ?? {}, at);
  writeJson(fileOf(page, key), { twin: FORMAT, at, value, ...(Object.keys(when).length ? { when } : {}) });
  return null;
}

function remove(page: string, key: string): string | null {
  const problem = keyProblem(key);
  if (problem === null) for (const place of [page, `${DRAFT}${page}`]) rmSync(fileOf(place, key), { force: true });
  return problem;
}

const Refused = z.looseObject({ code: z.string() });
const WHY: Record<string, string> = { ENOSPC: "this computer's disk is full", EDQUOT: "this computer's disk is full", EACCES: "twin may not write in this page's folder", EPERM: "twin may not write in this page's folder", EROFS: "this page's folder can only be read" };
const whyOf = (e: unknown) => {
  const code = Refused.safeParse(e).data?.code ?? "";
  return WHY[code] ?? (code || String(e));
};

const outcomeOf = (work: () => string | null): Outcome => {
  try {
    const why = work();
    return why === null ? { state: "done" } : { state: "failed", why };
  } catch (e) {
    return { state: "failed", why: `It could not be saved: ${whyOf(e)}.` };
  }
};

export const setStored = (page: string, key: string, value: unknown): Outcome => outcomeOf(() => put(page, key, value));
export const removeStored = (page: string, key: string): Outcome => outcomeOf(() => remove(page, key));

export const changeStore = (page: string, { set, gone }: Changes): Record<string, Outcome> => ({
  ...Object.fromEntries(gone.map((key) => [key, removeStored(page, key)])),
  ...Object.fromEntries(Object.entries(set).map(([key, value]) => [key, setStored(page, key, value)])),
});
