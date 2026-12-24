import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "../decisions.ts";
import { handledAt, openFixes, readStored, REFLECT_DIR, settledKeys } from "../fixes.ts";
import { compared, type Day, dateOf, groups, type Handed, overruled, shift, TRUST_DAYS, verdict, WINDOW_DAYS, weekly } from "../ledger.ts";
import { isLesson, keptIn, type LessonName, lessonsOf, noteId, readLessons, readRemoved, saidAgain } from "../lessons.ts";
import { clip, firstQuote, isFromChat, MISSES_FILE, readJsonl, readMisses, Tag, TAGS_FILE } from "../misses.ts";
import { bodyOf, NOTES_DIR, readNotes } from "../notes.ts";
import { loadProfile } from "../profile.ts";
import { type ImproveCommit, improveCommits, type Round as Commits, roundsOf } from "../rounds.ts";
import { redact } from "../transcript.ts";
import { AUDIT_DIR, ledger } from "./days.ts";
import { decidedData } from "./decided.ts";
import { toPlain } from "./markdown.ts";
import { soonData } from "./soon.ts";
import type { Decided, GrowthData, Round, Teach, WorkKind } from "./types.ts";

const WEEKS = 8;
const WEAKEST = 4;
const WORDS_CHARS = 160;
const WHAT_CHARS = 110;
const DAY = 86_400_000;

const share = (h: Handed) => (h.runs ? Math.round((100 * h.untouched) / h.runs) : null);

export const whatOf = (subject: string) => clip(subject.split(/;\s/)[0]!, WHAT_CHARS);

export function roundsIn(days: Day[], commits: Commits[], from: string, today: string): Round[] {
  return commits
    .filter((r) => r.date >= from && r.date <= today)
    .map((r) => {
      const v = verdict(days, r.date, today);
      const base = { date: r.date, what: r.commits.map((c) => whatOf(c.what)).reverse() };
      return v.kind === "early" ? { ...base, word: "early" as const, daysLeft: v.daysLeft } : { ...base, word: v.word, before: share(v.before.handed), after: share(v.after.handed) };
    })
    .reverse();
}

export const weakestOf = (days: Day[], from: string): WorkKind[] =>
  groups(days, from, (r) => r.kind ?? null)
    .flatMap((g) => (g.key !== null && g.handed.untouched < g.handed.runs ? [{ kind: g.key, runs: g.handed.runs, right: g.handed.untouched }] : []))
    .slice(0, WEAKEST);

const isAsked = (d: Decided) => d.action === "answer" && d.asked !== null;

function teachIn(names: LessonName[]): Teach[] {
  const nameOf = new Map(names.map((n) => [n.id, n.habit]));
  return readNotes()
    .notes.filter((n) => n.kind === "feedback" && n.status === "open")
    .map(({ file, title }) => {
      const body = toPlain(bodyOf(readFileSync(join(NOTES_DIR, file), "utf8")));
      const words = firstQuote(body) ?? body.split("\n\n")[0] ?? "";
      return { file, title: nameOf.get(noteId(file)) ?? redact(title), words: clip(redact(words), WORDS_CHARS) };
    })
    .reverse();
}

function mostlyAbout(keys: string[], tags: Tag[]): string | null {
  const causes = Map.groupBy(tags.filter((t) => isLesson(t) && keys.includes(t.key)), (t) => t.cause);
  const everSaid = (cause: string) => tags.filter((t) => isLesson(t) && t.cause === cause).length;
  return [...causes].sort(([one, a], [two, b]) => b.length - a.length || everSaid(two) - everSaid(one))[0]?.[0] ?? null;
}

function learningIn(commits: ImproveCommit[], now: Date): Pick<GrowthData, "lessons" | "fixes" | "again" | "teach"> {
  const stored = readStored();
  const misses = readMisses(join(AUDIT_DIR, MISSES_FILE));
  const removed = readRemoved();
  const mayQuoteChat = loadProfile().sources.claudeCode;
  const tags = readJsonl(join(REFLECT_DIR, TAGS_FILE), Tag).filter(keptIn(removed)).map((t) => (mayQuoteChat || !isFromChat(t) ? t : { ...t, said: "" }));
  const named = readLessons();
  const open = openFixes(stored?.proposals ?? [], { misses, tags, handled: handledAt(stored, commits), settled: settledKeys(commits) });
  const week = now.getTime() - WINDOW_DAYS * DAY;
  return {
    lessons: lessonsOf(tags, named, { commits: commits.map((c) => ({ ...c, what: whatOf(c.what) })), fixes: open, removed, today: dateOf(now) }),
    fixes: open.toSorted((a, b) => b.keys.length - a.keys.length).map(({ keys, title, change, check, plain }) => ({ keys, lesson: mostlyAbout(keys, tags), title, change: plain || change, check: plain || /^-?$/.test(check.trim()) ? "" : check })),
    again: { week: saidAgain(tags, week, now.getTime() + 1), before: saidAgain(tags, week - WINDOW_DAYS * DAY, week) },
    teach: teachIn(named.names),
  };
}

export async function growthData(now: Date): Promise<GrowthData> {
  const days = ledger();
  const today = dateOf(now);
  const weeks = weekly(days, today, WEEKS);
  const commits = improveCommits();
  const trustFrom = shift(today, -TRUST_DAYS);
  const decided = decidedData(now);
  const trust = overruled(days, trustFrom);
  const learning = learningIn(commits, now);
  const isNew = weeks.every((w) => !w.handed.runs) && !decided.length && !learning.lessons.length && !learning.teach.length;
  return {
    soon: isNew ? await soonData(weeks[0]!.from, now.getTime()) : null,
    weeks: weeks.map(({ from, to, handed: h }) => ({ from, to, runs: h.runs, right: h.untouched, wrong: h.fixed, more: h.more })),
    word: compared(weeks.at(-2)!.handed, weeks.at(-1)!.handed),
    rounds: roundsIn(days, roundsOf(commits), weeks[0]!.to, today),
    weakest: weakestOf(days, trustFrom),
    asked: decided.filter(isAsked).map((d) => d.at),
    changed: decided.filter((d) => d.changed).length,
    did: ACTIONS.map((action) => ({ action, count: decided.filter((d) => d.action === action).length })),
    trust: { made: trust.reduce((n, t) => n + t.made, 0), changed: trust.reduce((n, t) => n + t.corrected, 0) },
    ...learning,
  };
}
