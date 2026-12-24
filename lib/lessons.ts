import { z } from "zod";
import { type StoredProposal, readShape, writeShape } from "./fixes.ts";
import { dateOf } from "./ledger.ts";
import type { Tag } from "./misses.ts";
import type { ImproveCommit } from "./rounds.ts";

export const LESSONS_FILE = "lessons.json";
export const REMOVED_FILE = "removed.json";
export const LEARNED_DAYS = 14;
export const UNTAGGED = "untagged";
const DAY = 86_400_000;

export const LessonName = z.object({ id: z.string().min(1), mistake: z.string().min(1), short: z.string().min(1), habit: z.string().min(1) });
export type LessonName = z.infer<typeof LessonName>;
const Change = z.object({ commit: z.string(), at: z.iso.datetime(), did: z.string(), causes: z.array(z.string()) });
export type Change = z.infer<typeof Change>;
const Lessons = z.object({ names: z.array(LessonName), changes: z.array(Change) });
export type Lessons = z.infer<typeof Lessons>;

export const readLessons = (): Lessons => readShape(LESSONS_FILE, Lessons) ?? { names: [], changes: [] };

const Removed = z.record(z.string(), z.iso.datetime());
export type Removed = z.infer<typeof Removed>;

export const readRemoved = (): Removed => readShape(REMOVED_FILE, Removed) ?? {};

export function setRemoved(id: string, at: string | null) {
  const { [id]: _, ...others } = readRemoved();
  writeShape(REMOVED_FILE, at ? { ...others, [id]: at } : others);
}

export function keptIn(removed: Removed): (tag: Tag) => boolean {
  const until = new Map(Object.entries(removed));
  return (t) => t.at > (until.get(t.cause) ?? "");
}

export const noteId = (file: string) => `note:${file}`;

export const plainName = (id: string) => {
  const words = id.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

export type LessonEvent = { at: number } & ({ kind: "said"; project: string | null; text: string } | { kind: "changed"; text: string });
export type Lesson = { id: string; mistake: string; short: string; habit: string; days: number; isLearned: boolean; events: LessonEvent[]; fix: string[] | null; removedAt: string | null };

export const isLesson = (t: Tag) => t.agentFault && t.cause !== UNTAGGED;

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);

export function lessonsOf(tags: Tag[], { names, changes }: Lessons, { commits, fixes, removed, today }: { commits: ImproveCommit[]; removed: Removed; fixes: Pick<StoredProposal, "keys">[]; today: string }): Lesson[] {
  const removedAt = new Map(Object.entries(removed));
  const nameOf = new Map(names.map((n) => [n.id, n]));
  return [...Map.groupBy(tags.filter(isLesson), (t) => t.cause)]
    .map(([id, times]): Lesson => {
      const keys = new Set(times.map((t) => t.key));
      const fixed = commits.filter((c) => c.fixed.some((k) => keys.has(k)));
      const linked = changes.filter((c) => c.causes.includes(id) && c.at > (removedAt.get(id) ?? "") && !fixed.some((f) => f.hash === c.commit));
      const did = new Map(changes.map((c) => [c.commit, c.did]));
      const events: LessonEvent[] = [
        ...times.map((t): LessonEvent => ({ at: Date.parse(t.at), kind: "said", project: t.project, text: t.said })),
        ...fixed.map((c): LessonEvent => ({ at: Date.parse(c.at), kind: "changed", text: did.get(c.hash) || c.what })),
        ...linked.map((c): LessonEvent => ({ at: Date.parse(c.at), kind: "changed", text: c.did })),
      ];
      const lastSaid = times.map((t) => t.at).sort().at(-1) ?? today;
      const days = Math.max(0, daysBetween(dateOf(new Date(lastSaid)), today));
      const { mistake, short, habit } = nameOf.get(id) ?? { mistake: plainName(id), short: plainName(id), habit: plainName(id) };
      return { id, mistake, short, habit, days, isLearned: days >= LEARNED_DAYS, events: events.sort((a, b) => a.at - b.at), fix: fixes.find((f) => f.keys.some((k) => keys.has(k)))?.keys ?? null, removedAt: removedAt.get(id) ?? null };
    })
    .sort((a, b) => a.days - b.days || a.id.localeCompare(b.id));
}

export function saidAgain(tags: Tag[], from: number, to: number): number {
  const seen = new Set<string>();
  return tags
    .filter(isLesson)
    .toSorted((a, b) => a.at.localeCompare(b.at))
    .filter((t) => {
      const isRepeat = seen.has(t.cause);
      seen.add(t.cause);
      const at = Date.parse(t.at);
      return isRepeat && at >= from && at < to;
    }).length;
}
