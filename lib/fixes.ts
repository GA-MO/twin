import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { Miss, Tag } from "./misses.ts";
import { ROOT } from "./profile.ts";
import type { ImproveCommit } from "./rounds.ts";

export const REFLECT_DIR = join(ROOT, "state/reflect");
export const PROPOSALS_FILE = "proposals.json";
export const DECLINED_FILE = "declined.json";
export const ROUTES = ["rule", "mode", "skill", "contract", "collector", "engine", "project"] as const;
export const LADDER = ["structure", "check", "test", "verifier", "prose"] as const;
export const MIN_GROUP = 2;
const MAX_PROPOSALS = 5;
const DECLINED_KEPT = 500;

export const Proposal = z.object({ title: z.string().min(1), keys: z.array(z.string()), rule: z.string().nullable(), route: z.enum(ROUTES), level: z.enum(LADDER), check: z.string(), change: z.string().min(1), plain: z.string().min(1) });
const StoredProposal = Proposal.extend({ level: z.union([Proposal.shape.level, z.literal("unrated")]).default("unrated"), check: Proposal.shape.check.default(""), plain: z.string().default("") });
export type StoredProposal = z.infer<typeof StoredProposal>;
const Stored = z.object({ at: z.iso.datetime(), handled: z.iso.datetime().nullable(), basedOn: z.array(z.string()), proposals: z.array(StoredProposal) });
export type Stored = z.infer<typeof Stored>;

export function readShape<T>(file: string, shape: z.ZodType<T>): T | null {
  const path = join(REFLECT_DIR, file);
  if (!existsSync(path)) return null;
  try {
    return shape.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

export function writeShape(file: string, value: unknown) {
  const path = join(REFLECT_DIR, file);
  writeFileSync(`${path}.tmp`, `${JSON.stringify(value)}\n`);
  renameSync(`${path}.tmp`, path);
}

export const readStored = () => readShape(PROPOSALS_FILE, Stored);
export const readDeclined = () => new Set(readShape(DECLINED_FILE, z.array(z.string())) ?? []);

export function setDeclined(keys: string[], isDeclined: boolean) {
  const kept = [...readDeclined()].filter((k) => !keys.includes(k));
  const next = isDeclined ? [...kept, ...keys] : kept;
  writeShape(DECLINED_FILE, next.slice(-DECLINED_KEPT));
}

export function handledAt(stored: Stored | null, commits: ImproveCommit[]): string | null {
  const improvedAt = commits.find((c) => !c.fixed.length)?.at;
  return stored && improvedAt && improvedAt > stored.at ? improvedAt : (stored?.handled ?? null);
}

export const settledKeys = (commits: ImproveCommit[]): ReadonlySet<string> => new Set([...readDeclined(), ...commits.flatMap((c) => c.fixed)]);

export function openFixes(drafts: StoredProposal[], { misses, tags, handled, settled }: { misses: Miss[]; tags: Tag[]; handled: string | null; settled: ReadonlySet<string> }): StoredProposal[] {
  const at = new Map(misses.map((m) => [m.key, m.at]));
  const faults = new Set(tags.flatMap((t) => (t.agentFault ? [t.key] : [])));
  const isOpen = (k: string) => at.has(k) && faults.has(k) && !settled.has(k) && (handled === null || at.get(k)! > handled);
  return drafts
    .map((p) => ({ ...p, keys: [...new Set(p.keys)].filter(isOpen) }))
    .filter((p) => p.keys.length >= MIN_GROUP)
    .slice(0, MAX_PROPOSALS);
}
