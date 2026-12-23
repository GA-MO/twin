import type { Chat, Job, LiveData, Sub } from "../../lib/web/types.ts";
import type { Sent } from "../feed.ts";
import { doingNow, isOnItsWay, plural } from "../format.ts";
import type { BoardModel } from "./board.ts";
import type { Mood } from "./Face.tsx";
import type { Kind } from "./lights.ts";

const RECENT_MS = 10 * 60_000;
export const MAX_SUBS = 16;
const MAX_WORKING = 3;
const MAX_ALSO_WORKING = 3;
const MAX_ASLEEP = 5;

export type SentOf = (job: Job) => Sent | null;

export const isOver = (j: Job) => j.state === "ship" || j.state === "done";
export const isAsleep = (j: Job) => isOver(j) || j.state === "paused";
export const isWaiting = (j: Job) => j.state === "asking" || j.state === "stuck";

export const needsYou = (c: Chat, sentOf: SentOf) => c.ask !== null || c.jobs.some((j) => isWaiting(j) && !isOnItsWay(sentOf(j)));

export function visible(data: LiveData, showsOver: boolean, now: number, asked: string | null): Chat[] {
  const isShown = (j: Job) => showsOver || !isOver(j) || j.id === asked || (j.finishedAt !== null && now - j.finishedAt < RECENT_MS);
  return data.chats.map((c) => ({ ...c, jobs: c.jobs.filter(isShown) })).filter((c) => c.jobs.length || c.ask);
}

export type Tally = { asking: number; waiting: number; working: number; paused: number; over: number };

export function tally(data: LiveData, sentOf: SentOf): Tally {
  const jobs = data.chats.flatMap((c) => c.jobs);
  const waiting = jobs.filter((j) => isWaiting(j) && !isOnItsWay(sentOf(j))).length;
  const over = jobs.filter(isOver).length;
  const paused = jobs.filter((j) => j.state === "paused" && !isOnItsWay(sentOf(j))).length;
  return { paused, asking: data.chats.filter((c) => c.ask).length, waiting, over, working: jobs.length - waiting - paused - over };
}

const are = (n: number) => (n === 1 ? "is" : "are");

export function headline({ asking, waiting, working, paused, over }: Tally): { title: string; more: string | null; over: string | null } {
  const finished = over ? `${over} ${are(over)} finished.` : null;
  const stopped = paused ? `${paused} ${are(paused)} paused.` : "";
  const more = (words: string) => [words, stopped].filter(Boolean).join(" ") || null;
  const needy = [asking && plural(asking, "chat"), waiting && plural(waiting, "job")].filter(Boolean).join(" and ");
  if (needy) return { title: `${needy} ${asking + waiting === 1 ? "needs" : "need"} you.`, more: more(working ? `${waiting ? `${working} more` : plural(working, "job")} ${are(working)} working.` : ""), over: finished };
  if (working) return { title: `${plural(working, "job")} ${are(working)} working.`, more: more("Nobody is stuck."), over: finished };
  return { title: "Nothing is running.", more: more(""), over: finished };
}

export function kindOf(job: Job, sent: Sent | null): Kind {
  if (isOver(job)) return "done";
  if (sent?.state === "held") return "held";
  if (sent && sent.state !== "failed") return "live";
  if (job.state === "paused") return "done";
  return isWaiting(job) ? "ask" : "live";
}

export function moodOf(job: Job, sent: Sent | null): Mood {
  if (isOver(job)) return "done";
  if (sent && sent.state !== "failed") return "listen";
  if (job.state === "paused") return "done";
  if (isWaiting(job)) return job.state === "stuck" ? "stuck" : "ask";
  if (job.isQuiet) return "quiet";
  return doingNow(job) ? "work" : "listen";
}

export type Faces = { count: number; faces: Sub[] };

export function crewOf(job: Job): { working: Sub[]; moreWorking: Faces; done: Faces } {
  const group = (subs: Sub[], max: number): Faces => ({ count: subs.length, faces: subs.slice(0, max) });
  const working = job.subs.filter((s) => s.isRunning);
  return { working: working.slice(0, MAX_WORKING), moreWorking: group(working.slice(MAX_WORKING), MAX_ALSO_WORKING), done: group(job.subs.filter((s) => !s.isRunning), MAX_ASLEEP) };
}

export function chatNote(jobs: Job[]): string {
  if (!jobs.length) return "";
  const over = jobs.filter(isOver).length;
  return `Sent ${plural(jobs.length, "worker")}${over ? `, ${over} finished` : ""}`;
}

export const shownSubs = (job: Job) => job.subs.slice(0, MAX_SUBS);

export const toModel = (chats: Chat[], opened: string | null, sentOf: SentOf): BoardModel => ({
  opened,
  chats: chats.map((c) => ({
    key: c.id,
    isAsking: c.ask !== null,
    jobs: c.jobs.map((j) => ({
      key: j.id,
      kind: kindOf(j, sentOf(j)),
      calls: j.pace,
      subs: shownSubs(j).map((s) => ({ key: s.id, kind: s.isRunning ? "live" : "done", calls: s.calls })),
    })),
  })),
});
