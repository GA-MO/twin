import { isOpen } from "../briefs.ts";
import type { RunSummary, RunView } from "../dispatch.ts";
import { redact } from "../transcript.ts";
import { isQuiet, lane } from "../../mods/twin/hooks/lanes.ts";
import type { AnswerCount, Did, Job, JobState, Need, ReportRow, Steps, Sub } from "./types.ts";

const RECENT_MS = 10 * 60_000;
const STALE_MS = 5 * 60_000;
const ITEM = /(?:^|\s)[([]?([1-9])(?:\.(?=[\sก-๙])|[)\]])\s*(?=\S)/g;
const ASKS = /[?？]|ไหม|มั้ย|หรือ|อะไร|ไหน|เท่าไ|เมื่อไ|อย่างไร|ยังไง|\b(which|what|should|shall|do you|does|when|how|or)\b/i;

export const blank = (text: string | null | undefined) => ["", "-", "ไม่มี", "none"].includes((text ?? "").trim().toLowerCase());

export function numbered(text: string): { intro: string; items: string[] } {
  const marks = [...text.matchAll(ITEM)];
  const run: { start: number; end: number }[] = [];
  for (const m of marks) if (Number(m[1]) === run.length + 1) run.push({ start: m.index, end: m.index + m[0].length });
  if (run.length < 2) return { intro: text, items: [] };
  return {
    intro: text.slice(0, run[0]!.start).trim(),
    items: run.map((r, i) => text.slice(r.end, run[i + 1]?.start ?? text.length).trim().replace(/[,;]$/, "")),
  };
}

export function questionsIn(text: string): { text: string; list: string[] } {
  const { intro, items } = numbered(text);
  return items.filter((q) => ASKS.test(q)).length * 2 > items.length ? { text: intro, list: items } : { text, list: [] };
}

export const briefHead = (prompt: string): string => prompt.trimStart().split(/\n\s*\n/)[0] ?? "";

export const noteOf = (prompt: string): string | null => briefHead(prompt).match(/\bnotes\/([^\s/,)]+\.md)\b/)?.[1] ?? null;

export const planOf = (slug: string, prompt: string): string | null =>
  prompt.match(/\bdocs\/plans\/([\w.-]+\.md)\b/)?.[0] ?? (slug.startsWith("plan-") ? `docs/plans/${slug}.md` : null);

export type TurnNow = { startedAt: number; last: Did | null; spokeAt: number | null; steps: Steps | null };

export type RunFacts = { view: RunView; summary: RunSummary; title: string; startedAt: number; finishedAt: number | null; pace: number; turnNow: TurnNow | null; answers: AnswerCount; subs: Sub[]; queued: boolean; isHeld: boolean };

export function needOf(v: Pick<RunView, "status" | "turn" | "agent" | "report" | "answer" | "rawResult" | "stop" | "locks">, image: (lock: string, option: number) => string | null): Need | null {
  if (v.status === "running" || v.status === "closed") return null;
  if (v.turn === 0) return { kind: "stuck", text: `It never started. Ask ${v.agent} in Claude to send it again.`, canReply: false };
  if (v.status === "crashed") return { kind: "stuck", canReply: true, text: "The worker stopped before it could report. Send it a message to carry on." };
  const report = v.report;
  if (v.stop === "killed") return { kind: "stuck", canReply: true, text: "The computer ended it before it finished, often for lack of memory. It asked nothing." };
  if (v.stop) return { kind: "stuck", canReply: true, text: "Stopped before it finished. It asked nothing." };
  if (!report) return { kind: "stuck", canReply: true, text: [v.answer, v.rawResult].find((t) => !blank(t)) ?? "The worker finished without a report." };
  const waiting = v.locks.filter(isOpen);
  const picks = waiting.flatMap((l) => {
    const options = report.locks.find((r) => r.lock.trim().toLowerCase() === l.id)?.options ?? [];
    return options.length ? [{ id: l.id, part: l.part, options: options.map((o, i) => ({ name: o.name, why: o.why, image: image(l.id, i) })) }] : [];
  });
  if (picks.length) return { kind: "pick", text: blank(report.question) ? "Pick one to build from." : report.question!, locks: picks };
  if (report.outcome === "needs-approval") {
    const why = !blank(report.question) ? report.question! : !blank(report.pending) ? report.pending : report.did;
    return report.gates_requested.length ? { kind: "approve", text: why, gates: report.gates_requested } : { kind: "question", ...questionsIn(why), answers: report.answers };
  }
  if (report.outcome === "blocked") return { kind: "stuck", canReply: true, text: [report.question, report.pending, report.did].find((t) => !blank(t)) ?? "The worker is blocked." };
  const text = !blank(report.question) ? report.question! : report.pending;
  if (report.outcome === "needs-input") return { kind: "question", ...questionsIn(blank(text) ? report.did : text), answers: report.answers };
  const asked = questionsIn(text);
  return asked.list.length || !blank(report.question) ? { kind: "question", ...asked, answers: report.answers } : null;
}

const isWorking = (f: RunFacts) => f.queued || lane(f.summary) === "running";

function stateOf(f: RunFacts, need: Need | null): JobState {
  if (isWorking(f)) return "working";
  if (f.view.stop === "stopped" && f.isHeld) return "paused";
  if (need) return need.kind === "stuck" ? "stuck" : "asking";
  return f.view.landing.next ? "ship" : "done";
}

const landing = (f: RunFacts): Need | null =>
  f.view.landing.next && !f.isHeld
    ? { kind: "land", text: `Finished${f.view.landing.in ? ` and in ${f.view.landing.in}` : ""}, not in ${f.view.landing.next} yet. No open chat is handling it.` }
    : null;

const tidy = (text: string) => redact(text).replace(/[*_`]+/g, "").replace(/\s+/g, " ").trim();

export function hasMovedOn({ startedAt, last, spokeAt }: Omit<TurnNow, "steps">): boolean {
  const spoke = spokeAt ?? 0;
  return spoke < startedAt || (last !== null && last.at - spoke > STALE_MS);
}

function nowIn(f: RunFacts): string {
  if (f.queued) return "Starting on your answer";
  return f.turnNow && hasMovedOn(f.turnNow) ? "" : tidy(f.summary.doing);
}

export function toJob(f: RunFacts, now: number, image: (run: string, lock: string, option: number) => string | null): Job {
  const v = f.view;
  const need = isWorking(f) ? null : (needOf(v, (lock, option) => image(v.id, lock, option)) ?? landing(f));
  return {
    id: v.id,
    turn: v.turn,
    project: v.project,
    title: f.title,
    state: stateOf(f, need),
    now: nowIn(f),
    last: f.turnNow?.last ?? null,
    steps: f.turnNow?.steps ?? null,
    answers: f.answers,
    need,
    startedAt: f.startedAt,
    activeAt: f.summary.activeAt,
    finishedAt: isWorking(f) ? null : f.finishedAt,
    isQuiet: isQuiet(f.summary, now),
    pace: f.pace,
    subs: f.subs,
    landing: v.landing,
  };
}

export const isRecent = (job: Job, now: number) => job.finishedAt !== null && now - job.finishedAt < RECENT_MS;

const ROWS = [
  ["did", "Done"],
  ["pending", "Still to do"],
  ["checked", "Checked"],
  ["verified", "How it was checked"],
  ["clicked", "Clicked"],
  ["discovered", "Found on the way"],
  ["commits", "Commits"],
  ["ideas", "Ideas"],
] as const;

export function reportRows(report: RunSummary["report"]): ReportRow[] {
  if (!report) return [];
  return ROWS.flatMap(([key, label]) => {
    const value = report[key];
    const lines = (Array.isArray(value) ? value : [value]).filter((l) => !blank(l));
    return lines.length ? [{ label, lines }] : [];
  });
}
