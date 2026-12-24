import { existsSync, readdirSync } from "node:fs";
import { briefHead } from "../briefs.ts";
import { decidedIn } from "../dashboard.ts";
import { CLOCK_SLACK_MS } from "../decisions.ts";
import { readTurn, readRunFile, RUNS, type Run } from "../dispatch.ts";
import { type LedgerDecision, WINDOW_DAYS } from "../ledger.ts";
import { redact } from "../transcript.ts";
import { plainSlug, sentWords, spoken, titleOf, type Turn, turnsOf } from "./brief.ts";
import { ledger } from "./growth.ts";
import { blank, needOf } from "./jobs.ts";
import type { Decided } from "./types.ts";

const DAY = 86_400_000;

function runOf({ run, action, at }: LedgerDecision, ids: string[]): Run | null {
  if (run === null) return null;
  const sent = Date.parse(at) - CLOCK_SLACK_MS;
  const names = action === "dispatch" ? ids.filter((id) => id.replace(/^\d{4}-\d{4}-/, "") === run) : ids.filter((id) => id === run);
  const runs = names.flatMap((id) => {
    try {
      return [readRunFile(id)];
    } catch {
      return [];
    }
  });
  return action === "dispatch" ? (runs.filter((r) => Date.parse(r.startedAt) >= sent).sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0] ?? null) : (runs[0] ?? null);
}

type Words = Pick<Decided, "asked" | "reported" | "said" | "gates">;
const NOTHING: Words = { asked: null, reported: null, said: null, gates: [] };

export function before(run: Run, turns: Turn[], end: number, at: number): Pick<Words, "asked" | "reported"> {
  const last = turns[end - 1];
  const turn = last && readTurn(run, last.n);
  if (!turn || turn.finishedAt === null || turn.finishedAt > at + CLOCK_SLACK_MS) return NOTHING;
  const need = needOf({ ...turn, agent: run.agent, locks: [] }, () => null);
  if (need) return { asked: need.kind === "question" && need.list.length ? { text: redact(need.text), list: need.list.map(redact) } : spoken(need.text), reported: null };
  const did = turn.report?.did;
  return { asked: null, reported: blank(did) ? null : spoken(did ?? "") };
}

function wordsOf({ action, at }: LedgerDecision, run: Run, turns: Turn[]): Words {
  const sent = Date.parse(at);
  if (action === "dispatch") return { ...NOTHING, said: turns[0] ? spoken(briefHead(turns[0].prompt)) : null };
  if (action === "close") return { ...NOTHING, ...before(run, turns, turns.length, sent) };
  const index = turns.findIndex((t) => t.n > 1 && !t.isCheck && t.sentAt >= sent);
  const turn = turns[index];
  if (!turn) return NOTHING;
  const { gates, said } = sentWords(turn.prompt);
  return { ...before(run, turns, index, sent), gates, said: said ? spoken(said) : null };
}

export function decidedData(now: Date): Decided[] {
  const ids = existsSync(RUNS) ? readdirSync(RUNS) : [];
  const turns = new Map<string, Turn[]>();
  const { week } = decidedIn(ledger(), new Date(now.getTime() - WINDOW_DAYS * DAY), now);
  return week
    .map((d): Decided => {
      const run = runOf(d, ids);
      const base = { id: `${d.at} ${d.action} ${d.run}`, at: Date.parse(d.at), action: d.action, changed: d.correctedAt === null ? null : { at: Date.parse(d.correctedAt), said: redact(d.corrected ?? "") } };
      if (!run) return { ...base, ...NOTHING, run: null, project: null, title: d.run ? plainSlug(d.run.replace(/^\d{4}-\d{4}-/, "")) : "A job" };
      const own = turns.get(run.id) ?? turnsOf(run.id);
      turns.set(run.id, own);
      return { ...base, ...wordsOf(d, run, own), run: run.id, project: run.project, title: titleOf(own[0]?.prompt ?? "", run) };
    })
    .sort((a, b) => b.at - a.at);
}
