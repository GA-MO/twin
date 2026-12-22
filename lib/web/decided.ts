import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { ASK_LIST_HEAD } from "../briefs.ts";
import { decidedIn } from "../dashboard.ts";
import { readTurn, readRunFile, RUNS, type Run } from "../dispatch.ts";
import { type LedgerDecision, WINDOW_DAYS } from "../ledger.ts";
import { redact } from "../transcript.ts";
import { ledger } from "./growth.ts";
import { blank, briefHead, goalOf, needOf, numbered } from "./jobs.ts";
import type { Decided, Spoken } from "./types.ts";

const DAY = 86_400_000;
const CLOCK_SLACK_MS = 2_000;
const APPROVED = /^อนุมัติแล้ว: ([^\n(]+?) \(เฉพาะ turn นี้\)\n?/;
const ADDED_BY_TWIN = [ASK_LIST_HEAD, "Lock first. ", "Secrets are already in the environment as "].map((head) => `\n\n${head}`);

type Turn = { n: number; sentAt: number; prompt: string; isCheck: boolean };

export function sentWords(prompt: string): { gates: string[]; said: string } {
  const gates = prompt.match(APPROVED)?.[1]?.split(", ") ?? [];
  const body = `\n\n${prompt.replace(APPROVED, "")}`;
  const end = Math.min(body.length, ...ADDED_BY_TWIN.map((head) => body.indexOf(head)).filter((at) => at >= 0));
  return { gates, said: body.slice(0, end).trim() };
}

export function spoken(text: string): Spoken {
  const plain = redact(text).replace(/[*`]+/g, "").trim();
  if (plain.includes("\n")) return { text: plain, list: [] };
  const { intro, items } = numbered(plain);
  return { text: intro, list: items };
}

function turnsOf(run: string): Turn[] {
  const dir = join(RUNS, run);
  return readdirSync(dir)
    .flatMap((name): Turn[] => {
      const file = join(dir, name, "prompt.md");
      const n = Number(name.match(/^turn-(\d+)$/)?.[1]);
      if (!n || !existsSync(file)) return [];
      const has = (mark: string) => existsSync(join(dir, name, mark));
      const prompt = readFileSync(file, "utf8");
      return [{ n, sentAt: statSync(file).mtimeMs, prompt, isCheck: (has("check") || has("click-check")) && !has("touch") && !APPROVED.test(prompt) }];
    })
    .sort((a, b) => a.n - b.n);
}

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

function before(run: Run, turns: Turn[], end: number, at: number): Pick<Words, "asked" | "reported"> {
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
      if (!run) return { ...base, ...NOTHING, run: null, project: null, title: d.run?.replace(/^\d{4}-\d{4}-/, "").replaceAll("-", " ") ?? "A job" };
      const own = turns.get(run.id) ?? turnsOf(run.id);
      turns.set(run.id, own);
      return { ...base, ...wordsOf(d, run, own), run: run.id, project: run.project, title: redact(goalOf(own[0]?.prompt ?? "") ?? run.slug.replaceAll("-", " ")) };
    })
    .sort((a, b) => b.at - a.at);
}
