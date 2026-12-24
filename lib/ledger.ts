import { existsSync, readFileSync } from "node:fs";
import { z } from "zod";
import { ACTIONS, type History, isChase, isCorrection, isGoAhead, REPLIES, type Reply } from "./decisions.ts";
import { tr } from "./lang.ts";
import { redact } from "./transcript.ts";

export const LEDGER_FILE = "ledger.jsonl";
export const VERDICT_DAYS = 7;
export const WINDOW_DAYS = 7;
export const TRUST_DAYS = 30;
export const PROJECT_MIN_RUNS = 3;
const QUOTE_CHARS = 160;
const MIN_RUNS = 10;
const SIGMAS = 2;

const LedgerDecision = z.object({
  at: z.string(),
  action: z.enum(ACTIONS),
  run: z.string().nullable(),
  cause: z.enum(["notification", "schedule"]),
  correctedAt: z.string().nullable().default(null),
  corrected: z.string().nullable(),
});
const LedgerAsk = z.object({ at: z.string(), reply: z.enum(REPLIES), action: z.enum(ACTIONS).nullable(), asked: z.string(), said: z.string() });
const TOUCHES = ["none", "more", "fix"] as const;
export type Touch = (typeof TOUCHES)[number];
const fromTouched = (run: unknown) => (typeof run === "object" && run !== null && "touched" in run && typeof run.touched === "boolean" && !("touch" in run) ? { ...run, touch: run.touched ? "more" : "none" } : run);
const withoutNullKind = (run: unknown) => (typeof run === "object" && run !== null && "kind" in run && run.kind === null ? Object.fromEntries(Object.entries(run).filter(([k]) => k !== "kind")) : run);
const LedgerRun = z.preprocess((run) => fromTouched(withoutNullKind(run)), z.object({ id: z.string(), project: z.string().nullable(), kind: z.string().optional(), touch: z.enum(TOUCHES), settled: z.boolean(), dropped: z.boolean().default(false) }));
const count = z.number().int().min(0);
const Day = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  prompts: count,
  goAheads: count,
  corrections: count,
  chases: count,
  asks: count,
  model: z.string().nullable(),
  version: z.string().nullable(),
  decisions: z.array(LedgerDecision),
  recommended: z.array(LedgerAsk),
  runs: z.array(LedgerRun),
});
export type Day = z.infer<typeof Day>;
export type LedgerDecision = z.infer<typeof LedgerDecision>;
export type LedgerAsk = z.infer<typeof LedgerAsk>;
export type LedgerRun = z.infer<typeof LedgerRun>;

export const dateOf = (d: Date) => d.toLocaleDateString("sv-SE");

export function shift(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + days);
  return dateOf(d);
}

function mostCommon(values: string[]): string | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}

export function buildDays(h: History, runs: (LedgerRun & { date: string })[], quotes: boolean): Day[] {
  const quote = (text: string, cut: (clean: string) => string) => (quotes ? cut(redact(text)) : "");
  const days = new Map<string, Day>();
  const seen = new Map<string, { models: string[]; versions: string[] }>();
  const day = (date: string) => {
    const d = days.get(date) ?? { date, prompts: 0, goAheads: 0, corrections: 0, chases: 0, asks: 0, model: null, version: null, decisions: [], recommended: [], runs: [] };
    days.set(date, d);
    return d;
  };
  for (const e of h.exchanges) {
    const d = day(dateOf(e.at));
    d.prompts++;
    if (isGoAhead(e)) d.goAheads++;
    if (isCorrection(e)) d.corrections++;
    if (isChase(e)) d.chases++;
  }
  for (const a of h.asks) {
    const d = day(dateOf(a.at));
    d.asks++;
    if (a.recommended) d.recommended.push({ at: a.at.toISOString(), reply: a.reply, action: a.action, asked: quote(a.asked, (s) => s.slice(-QUOTE_CHARS)), said: quote(a.said, (s) => s.slice(0, QUOTE_CHARS)) });
  }
  for (const x of h.decisions)
    day(dateOf(x.at)).decisions.push({
      at: x.at.toISOString(),
      action: x.action,
      run: x.run,
      cause: x.cause,
      correctedAt: x.corrected?.at.toISOString() ?? null,
      corrected: x.corrected ? quote(x.corrected.said, (s) => s.slice(0, QUOTE_CHARS)) : null,
    });
  for (const { date, ...r } of runs) day(date).runs.push(r);
  for (const s of h.seen) {
    const at = dateOf(s.at);
    const entry = seen.get(at) ?? { models: [], versions: [] };
    seen.set(at, entry);
    if (s.model) entry.models.push(s.model);
    if (s.version) entry.versions.push(s.version);
  }
  for (const [date, s] of seen) Object.assign(day(date), { model: mostCommon(s.models), version: mostCommon(s.versions) });
  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export function mergeDays(stored: Day[], fresh: Day[], horizon: Date, excluded: Set<string>): Day[] {
  const days = new Map(stored.map((d) => [d.date, { ...d, runs: d.runs.filter((r) => !excluded.has(r.id)) }]));
  const lost = horizon.toISOString();
  const lostDate = dateOf(horizon);
  for (const f of fresh) {
    const s = days.get(f.date);
    if (!s) {
      days.set(f.date, f);
      continue;
    }
    const decided = new Set(f.decisions.flatMap((d) => [`${d.at} ${d.action} ${d.run}`, `${d.at} ${d.action} null`]));
    const asked = new Set(f.recommended.map((a) => a.at));
    const most = (pick: (d: Day) => number) => (f.date <= lostDate ? Math.max(pick(s), pick(f)) : pick(f));
    const runs = new Map([...s.runs, ...f.runs].map((r) => [r.id, r]));
    days.set(f.date, {
      date: f.date,
      prompts: most((d) => d.prompts),
      goAheads: most((d) => d.goAheads),
      corrections: most((d) => d.corrections),
      chases: most((d) => d.chases),
      asks: most((d) => d.asks),
      model: f.model ?? s.model,
      version: f.version ?? s.version,
      decisions: [...s.decisions.filter((d) => d.at < lost && !decided.has(`${d.at} ${d.action} ${d.run}`)), ...f.decisions].sort((a, b) => a.at.localeCompare(b.at)),
      recommended: [...s.recommended.filter((a) => a.at < lost && !asked.has(a.at)), ...f.recommended].sort((a, b) => a.at.localeCompare(b.at)),
      runs: [...runs.values()],
    });
  }
  return [...days.values()].map((d) => ({ ...d, decisions: d.decisions.filter((x) => x.run === null || !excluded.has(x.run)) })).sort((a, b) => a.date.localeCompare(b.date));
}

export const withoutQuotes = (days: Day[]): Day[] =>
  days.map((d) => ({ ...d, decisions: d.decisions.map((x) => ({ ...x, corrected: x.corrected === null ? null : "" })), recommended: d.recommended.map((a) => ({ ...a, asked: "", said: "" })) }));

export function readLedger(path: string): Day[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line, i) => {
      const day = (() => {
        try {
          return Day.safeParse(JSON.parse(line));
        } catch {
          return null;
        }
      })();
      if (!day?.success) throw new Error(tr(`${path} บรรทัด ${i + 1} อ่านไม่ได้: แก้หรือลบบรรทัดนั้น (ประวัติของวันนั้นจะหาย) แล้ว sync อีกครั้ง`, `${path} line ${i + 1} cannot be read: correct or delete that line (that day's history is lost), then sync again`));
      return day.data;
    });
}

export const serialize = (days: Day[]) =>
  z
    .array(Day)
    .parse(days)
    .map((d) => `${JSON.stringify(d)}\n`)
    .join("");

export type Handed = { runs: number; untouched: number; fixed: number; more: number; dropped: number; waiting: number };
export type Totals = { prompts: number; corrections: number; handed: Handed };

export function handed(runs: LedgerRun[]): Handed {
  const counted = runs.filter((r) => r.touch !== "none" || r.settled);
  const left = counted.filter((r) => r.touch === "none");
  const dropped = left.filter((r) => r.dropped).length;
  return { runs: counted.length, untouched: left.length - dropped, fixed: counted.filter((r) => r.touch === "fix").length, more: counted.filter((r) => r.touch === "more").length, dropped, waiting: runs.length - counted.length };
}

const correction = (d: LedgerDecision) => `${d.run}\n${d.correctedAt ?? d.corrected}`;

export const corrections = (ds: LedgerDecision[]) => new Set(ds.filter((d) => d.corrected !== null).map(correction)).size;

export function overruled(days: Day[], from: string) {
  const recent = days.filter((d) => d.date >= from).flatMap((d) => d.decisions);
  const last = new Map<string, LedgerDecision>();
  for (const d of recent) {
    const held = last.get(correction(d));
    if (d.corrected !== null && (!held || held.at <= d.at)) last.set(correction(d), d);
  }
  return ACTIONS.map((action) => ({ action, made: recent.filter((d) => d.action === action).length, corrected: [...last.values()].filter((d) => d.action === action).length }));
}

export function followed(asks: { reply: Reply }[]): { agreed: number; judged: number } {
  const judged = asks.filter((a) => a.reply !== "other");
  return { agreed: judged.filter((a) => a.reply === "agreed").length, judged: judged.length };
}

export function groups(days: Day[], from: string, key: (r: LedgerRun) => string | null): { key: string | null; runs: LedgerRun[]; handed: Handed }[] {
  const by = new Map<string | null, LedgerRun[]>();
  for (const r of days.filter((d) => d.date >= from).flatMap((d) => d.runs)) by.set(key(r), [...(by.get(key(r)) ?? []), r]);
  return [...by]
    .map(([k, runs]) => ({ key: k, runs, handed: handed(runs) }))
    .filter((r) => r.handed.runs >= PROJECT_MIN_RUNS)
    .sort((a, b) => a.handed.untouched / a.handed.runs - b.handed.untouched / b.handed.runs || b.handed.runs - a.handed.runs);
}

export const projects = (days: Day[], from: string) => groups(days, from, (r) => r.project).map(({ key, ...r }) => ({ project: key, ...r }));

const totals = (days: Day[]): Totals => ({
  prompts: days.reduce((n, d) => n + d.prompts, 0),
  corrections: days.reduce((n, d) => n + d.corrections, 0),
  handed: handed(days.flatMap((d) => d.runs)),
});

export type Word = "better" | "worse" | "unclear" | "thin";
export type Verdict = { kind: "early"; daysLeft: number } | { kind: "judged"; word: Word; before: Totals; after: Totals };

export function compared(before: Handed, after: Handed): Word {
  if (before.runs < MIN_RUNS || after.runs < MIN_RUNS) return "thin";
  const pooled = (before.untouched + after.untouched) / (before.runs + after.runs);
  const error = Math.sqrt(pooled * (1 - pooled) * (1 / before.runs + 1 / after.runs));
  const sigmas = error === 0 ? 0 : (after.untouched / after.runs - before.untouched / before.runs) / error;
  return sigmas >= SIGMAS ? "better" : sigmas <= -SIGMAS ? "worse" : "unclear";
}

export type HandedWeek = { from: string; to: string; handed: Handed };

export const weekly = (days: Day[], today: string, count: number): HandedWeek[] =>
  Array.from({ length: count }, (_, i) => {
    const to = shift(today, -WINDOW_DAYS * (count - 1 - i));
    const from = shift(to, 1 - WINDOW_DAYS);
    return { from, to, handed: handed(days.filter((d) => d.date >= from && d.date <= to).flatMap((d) => d.runs)) };
  });

export function verdict(days: Day[], date: string, today: string): Verdict {
  const end = shift(date, VERDICT_DAYS);
  if (today <= end) {
    let daysLeft = 1;
    while (shift(today, daysLeft) <= end) daysLeft++;
    return { kind: "early", daysLeft };
  }
  const window = (from: string, to: string) => totals(days.filter((d) => d.date >= from && d.date <= to));
  const before = window(shift(date, -VERDICT_DAYS), shift(date, -1));
  const after = window(shift(date, 1), end);
  return { kind: "judged", word: compared(before.handed, after.handed), before, after };
}

export function modelChanges(days: Day[]): { date: string; model: string }[] {
  const used = days.flatMap((d) => (d.model ? [{ date: d.date, model: d.model }] : []));
  return used.filter((d, i) => i > 0 && used[i - 1]!.model !== d.model);
}
