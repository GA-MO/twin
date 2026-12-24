import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { isEnabled, loadCollector, readFragments } from "../collector.ts";
import { isHarness, SETTLE_HOURS, settlesAt } from "../counted.ts";
import { briefOf, readRun, readRunFile, type Run, RUNS } from "../dispatch.ts";
import { dateOf } from "../ledger.ts";
import { DAILY_AT, SYNC_MINUTES } from "../os.ts";
import { loadProfile, type Profile } from "../profile.ts";
import { titleOf } from "./brief.ts";
import type { FirstJob, Soon } from "./types.ts";

const MINUTE = 60_000;
const ROUND = 10 * MINUTE;
const LATE = 60 * MINUTE;

export type Counting = { last: number; every: number };

function dailyAfter(at: number): number {
  const day = new Date(at);
  day.setHours(DAILY_AT.hour, DAILY_AT.minute, 0, 0);
  if (day.getTime() <= at) day.setDate(day.getDate() + 1);
  return day.getTime();
}

export function countedBy(ready: number, { last, every }: Counting, now: number): number | null {
  const next = (at: number) => Math.min(at + every + SYNC_MINUTES * MINUTE, dailyAfter(at));
  let at = next(last);
  if (at < now - LATE) return null;
  at = Math.max(at, now);
  while (at < ready) at = next(at);
  return Math.ceil(at / ROUND) * ROUND;
}

async function countingOf(profile: Profile): Promise<Counting | null> {
  const audit = await loadCollector("audit");
  const [row] = readFragments(["audit"]);
  if (profile.schedule === false || !isEnabled(audit, "audit", profile) || row?.status !== "ok") return null;
  return { last: Date.parse(row.ranAt), every: audit.everyMinutes * MINUTE };
}

const ORDER = { done: 0, working: 1, stopped: 2 } as const satisfies Record<FirstJob["state"], number>;
const readyAt = (job: FirstJob) => (job.state === "done" ? job.settlesAt : 0);

const neverRan = (id: string) => existsSync(join(RUNS, id, "closed.md")) && !existsSync(join(RUNS, id, "turn-1", "pid"));

function jobsSince(from: string): Run[] {
  if (!existsSync(RUNS)) return [];
  return readdirSync(RUNS).flatMap((id) => {
    try {
      const run = readRunFile(id);
      return isHarness(run) || neverRan(id) || dateOf(new Date(run.startedAt)) < from ? [] : [run];
    } catch {
      return [];
    }
  });
}

export async function soonData(from: string, now: number): Promise<Soon> {
  const profile = loadProfile();
  const counting = await countingOf(profile);
  const withinHours = counting && countedBy(now, counting, now) !== null ? SETTLE_HOURS + counting.every / (60 * MINUTE) : null;
  const jobs = jobsSince(from).map((run): FirstJob => {
    const base = { title: titleOf(briefOf(run.id), run), project: run.project };
    const settles = settlesAt(join(RUNS, run.id));
    if (settles !== null) return { ...base, state: "done", settlesAt: settles, waitHours: SETTLE_HOURS, showsBy: counting && countedBy(settles, counting, now) };
    return readRun(run.id).status === "running" ? { ...base, state: "working", withinHours } : { ...base, state: "stopped" };
  });
  const [job = null] = jobs.sort((a, b) => ORDER[a.state] - ORDER[b.state] || readyAt(a) - readyAt(b));
  return { job, readsChats: profile.sources.claudeCode };
}
