import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { briefOf, hasQueued, openRunIds, readRun, type RunView, summarize, tailLines, transcriptOf } from "../dispatch.ts";
import { NOTES_DIR } from "../notes.ts";
import { loadProfile, ROOT } from "../profile.ts";
import { type LiveSession, liveSessions } from "../sessions.ts";
import { redact } from "../transcript.ts";
import { roleOf, shorten } from "./doing.ts";
import { goalOf, noteOf, planOf, type RunFacts, toJob } from "./jobs.ts";
import { readPulses } from "./pulse.ts";
import type { Job } from "./types.ts";

const RUNNING_MAX_AGE = 10_000;
const WAITING_MAX_AGE = 60_000;
const SESSIONS_MAX_AGE = 8_000;
const NAME_MAX_AGE = 60_000;
const STARTING_MS = 60_000;
const TAIL = 4 * 1024 * 1024;
const TITLE_LINES = 4_000;

const mtime = (path: string) => (existsSync(path) ? statSync(path).mtimeMs : 0);

export type OpenRun = { view: RunView; job: Job; note: string | null; plan: string | null };
export type ChatName = { name: string; isOpen: boolean };

const noteTitle = (file: string): string | null => {
  const path = join(NOTES_DIR, file);
  return existsSync(path) ? (readFileSync(path, "utf8").match(/^#\s+(.+)$/m)?.[1]?.trim() ?? null) : null;
};

function customTitle(session: string): string | null {
  const file = transcriptOf(session);
  if (!file) return null;
  let left = TITLE_LINES;
  for (const line of tailLines(file)) {
    if (left-- === 0) return null;
    if (!line.includes('"customTitle"')) continue;
    try {
      const row: unknown = JSON.parse(line);
      if (row !== null && typeof row === "object" && "customTitle" in row && typeof row.customTitle === "string") return row.customTitle;
    } catch {}
  }
  return null;
}

export const stillPath = (run: string, lock: string, option: number) => `/api/still/${encodeURIComponent(run)}/${lock}/${option}`;

export function createReader() {
  const views = new Map<string, { sign: string; at: number; view: RunView }>();
  const briefs = new Map<string, { title: string; note: string | null; plan: string | null }>();
  const names = new Map<string, { at: number; name: string | null }>();
  const workerPulse = readPulses(TAIL);
  const subPulse = readPulses(null);
  let sessions: { at: number; live: LiveSession[] | null } | null = null;

  const live = (now: number) => {
    if (!sessions || now - sessions.at > SESSIONS_MAX_AGE) sessions = { at: now, live: liveSessions(5_000) };
    return sessions.live;
  };

  const view = (id: string, now: number): RunView => {
    const dir = join(ROOT, "runs", id);
    const known = views.get(id);
    const sign = (turn: number) => [dir, join(dir, `turn-${turn}`), join(dir, `turn-${turn}`, "exit"), join(dir, `turn-${turn + 1}`, "pid"), join(dir, "owner"), join(dir, "handling"), join(dir, "run.json")].map(mtime).join(" ");
    if (known && known.sign === sign(known.view.turn) && now - known.at < (known.view.status === "running" ? RUNNING_MAX_AGE : WAITING_MAX_AGE)) return known.view;
    const fresh = readRun(id);
    views.set(id, { sign: sign(fresh.turn), at: now, view: fresh });
    return fresh;
  };

  const brief = (v: RunView) => {
    const known = briefs.get(v.id);
    if (known) return known;
    const prompt = briefOf(v.id);
    const note = noteOf(prompt);
    const isPlan = v.slug.startsWith("plan-");
    const made = { title: (isPlan && note ? noteTitle(note) : null) ?? goalOf(prompt) ?? v.slug.replaceAll("-", " "), note, plan: planOf(v.slug, prompt) };
    briefs.set(v.id, made);
    return made;
  };

  const facts = (v: RunView, now: number): RunFacts => {
    const summary = summarize(v);
    const file = transcriptOf(v.session);
    const dir = join(ROOT, "runs", v.id, `turn-${v.turn}`);
    const isRunning = v.status === "running";
    return {
      view: v,
      summary,
      title: brief(v).title,
      startedAt: Date.parse(v.startedAt),
      finishedAt: isRunning ? null : mtime(join(dir, "exit")) || summary.activeAt,
      pace: isRunning && file ? workerPulse(file, now).recent : 0,
      queued: !isRunning && hasQueued(v.id),
      subs: summary.agents.map((a) => {
        const p = file ? subPulse(join(file.replace(/\.jsonl$/, "/subagents"), `${a.id}.jsonl`), now) : { calls: 0, startedAt: null, doing: null };
        return { id: a.id, role: shorten(roleOf(a.type, a.description), 60), title: redact(a.description), now: p.doing ?? shorten(a.doing), isRunning: isRunning && a.isRunning, calls: p.calls, startedAt: p.startedAt ?? a.activeAt, activeAt: a.activeAt };
      }),
    };
  };

  const open = (now: number): OpenRun[] =>
    openRunIds()
      .flatMap((id) => {
        try {
          const v = view(id, now);
          const isStarting = v.turn === 0 && now - Date.parse(v.startedAt) < STARTING_MS;
          if (v.probe || v.status === "closed" || isStarting) return [];
          const { note, plan } = brief(v);
          return [{ view: v, job: toJob(facts(v, now), now, stillPath), note, plan }];
        } catch {
          return [];
        }
      })
      .sort((a, b) => a.job.startedAt - b.job.startedAt || a.job.id.localeCompare(b.job.id));

  const chatName = (session: string, now: number): ChatName => {
    const known = names.get(session);
    const isOpen = (live(now) ?? []).find((s) => s.sessionId === session);
    const name = known && now - known.at < NAME_MAX_AGE ? known.name : loadProfile().sources.claudeCode ? customTitle(session) : null;
    if (!known || known.name !== name || now - known.at >= NAME_MAX_AGE) names.set(session, { at: now, name });
    return { name: name ?? isOpen?.name ?? "Closed chat", isOpen: isOpen !== undefined };
  };

  const one = (id: string, now: number): OpenRun | null => open(now).find((r) => r.view.id === id) ?? null;

  return { open, one, chatName, forget: (id: string) => void views.delete(id) };
}

export type Reader = ReturnType<typeof createReader>;
