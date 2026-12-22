import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { ACTIONS } from "../decisions.ts";
import { decidedIn } from "../dashboard.ts";
import { handledAt, openFixes, readStored, REFLECT_DIR, settledKeys } from "../fixes.ts";
import { compared, type Day, dateOf, groups, type Handed, LEDGER_FILE, overruled, readLedger, shift, TRUST_DAYS, verdict, WINDOW_DAYS, weekly } from "../ledger.ts";
import { clip, type Miss, MISSES_FILE, readJsonl, readMisses, Tag, TAGS_FILE } from "../misses.ts";
import { ROOT } from "../profile.ts";
import { type ImproveCommit, improveCommits, type Round as Commits, roundsOf } from "../rounds.ts";
import { redact } from "../transcript.ts";
import type { Fix, GrowthData, Round, WorkKind } from "./types.ts";

const AUDIT_DIR = join(ROOT, "state/audit");
const LEDGER = join(AUDIT_DIR, LEDGER_FILE);
const WEEKS = 8;
const WEAKEST = 4;
const SAID_CHARS = 220;
const WHAT_CHARS = 110;
const DAY = 86_400_000;

let read: { stamp: number; days: Day[] } | null = null;

export function ledger(): Day[] {
  if (!existsSync(LEDGER)) return [];
  const stamp = statSync(LEDGER).mtimeMs;
  if (read?.stamp !== stamp) read = { stamp, days: readLedger(LEDGER) };
  return read.days;
}

export const firstDay = (): string | null => ledger()[0]?.date ?? null;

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

const QUOTED = /"([^"\n]{6,})"|“([^”\n]{6,})”|(?<=^|[\s(])'([^'\n]{6,})'(?=$|[\s),.:])/g;

export function ownerWords({ kind, said }: Pick<Miss, "kind" | "said">): string {
  const text = redact(said).replace(/\[Attached [^\]]*\]/g, "").trim();
  const quotes = kind === "sent-back" ? [...text.matchAll(QUOTED)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").trim()) : [];
  return clip(quotes.length ? quotes.join(" · ") : text, SAID_CHARS);
}

function fixesIn(commits: ImproveCommit[]): Pick<GrowthData, "fixes" | "faults"> {
  const stored = readStored();
  const misses = readMisses(join(AUDIT_DIR, MISSES_FILE));
  const byKey = new Map(misses.map((m) => [m.key, m]));
  const tags = readJsonl(join(REFLECT_DIR, TAGS_FILE), Tag);
  const open = openFixes(stored?.proposals ?? [], { misses, tags, handled: handledAt(stored, commits), settled: settledKeys(commits) });
  const faults = new Set(tags.flatMap((t) => (t.agentFault && byKey.has(t.key) ? [t.key] : [])));
  const fixes = open.map(({ keys, title, route, change, check }) => ({
    keys,
    title,
    route,
    change,
    check: /^-?$/.test(check.trim()) ? "" : check,
    said: keys
      .flatMap((k) => byKey.get(k) ?? [])
      .map((m) => ({ text: ownerWords(m), at: Date.parse(m.at), project: m.project }))
      .sort((a, b) => b.at - a.at),
  }));
  return { fixes, faults: { all: faults.size, covered: new Set(open.flatMap((f) => f.keys)).size } };
}

export function growthData(now: Date): GrowthData {
  const days = ledger();
  const today = dateOf(now);
  const weeks = weekly(days, today, WEEKS);
  const commits = improveCommits();
  const trustFrom = shift(today, -TRUST_DAYS);
  const { week: decided } = decidedIn(days, new Date(now.getTime() - WINDOW_DAYS * DAY), now);
  const trust = overruled(days, trustFrom);
  return {
    weeks: weeks.map(({ from, to, handed: h }) => ({ from, to, runs: h.runs, right: h.untouched, wrong: h.fixed, more: h.more })),
    word: compared(weeks.at(-2)!.handed, weeks.at(-1)!.handed),
    rounds: roundsIn(days, roundsOf(commits), weeks[0]!.to, today),
    weakest: weakestOf(days, trustFrom),
    did: ACTIONS.map((action) => ({ action, count: decided.filter((d) => d.action === action).length })),
    trust: { made: trust.reduce((n, t) => n + t.made, 0), changed: trust.reduce((n, t) => n + t.corrected, 0) },
    ...fixesIn(commits),
  };
}
