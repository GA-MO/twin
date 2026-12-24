import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { noteOf } from "../briefs.ts";
import { briefOf, hasQueued, lastTurn, openRunIds, readRun, type RunView, summarize, tailLines, transcriptOf } from "../dispatch.ts";
import { loadProfile, ROOT } from "../profile.ts";
import { type LiveSession, liveSessions, statusNow } from "../sessions.ts";
import { redact } from "../transcript.ts";
import { countOf, createAnswers } from "./answers.ts";
import { type ChatStatus, type OpenAsk, openAskIn } from "./asks.ts";
import { titleOf } from "./brief.ts";
import { roleOf, shorten } from "./doing.ts";
import { planOf, type RunFacts, toJob, type TurnNow } from "./jobs.ts";
import { readPulses } from "./pulse.ts";
import { stepsOf, tasksSince } from "./steps.ts";
import type { Answer, ChatAsk, Job } from "./types.ts";

const RUNNING_MAX_AGE = 10_000;
const WAITING_MAX_AGE = 60_000;
const SESSIONS_MAX_AGE = 8_000;
const SESSIONS_KEPT = 5 * 60_000;
const NAME_MAX_AGE = 60_000;
const STARTING_MS = 60_000;
const TAIL = 4 * 1024 * 1024;
const TITLE_LINES = 4_000;

const mtime = (path: string) => (existsSync(path) ? statSync(path).mtimeMs : 0);

export type OpenRun = { view: RunView; job: Job; note: string | null; plan: string | null; answers: Answer[] };
export type ChatName = { name: string; isOpen: boolean };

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
  const questions = new Map<string, { sign: string; ask: OpenAsk | null }>();
  const workerPulse = readPulses(TAIL);
  const subPulse = readPulses(null);
  const answersOf = createAnswers();
  let sessions: { at: number; readAt: number; live: LiveSession[] | null } | null = null;

  const live = (now: number) => {
    if (sessions && now - sessions.at <= SESSIONS_MAX_AGE) return sessions.live;
    const fresh = liveSessions(5_000);
    const last = sessions;
    sessions = fresh || !last || now - last.readAt > SESSIONS_KEPT ? { at: now, readAt: now, live: fresh } : { ...last, at: now };
    return sessions.live;
  };

  const view = (id: string, now: number): RunView => {
    const dir = join(ROOT, "runs", id);
    const known = views.get(id);
    const sign = (turn: number) => [dir, join(dir, `turn-${turn}`), join(dir, `turn-${turn}`, "exit"), join(dir, `turn-${turn + 1}`, "pid"), join(dir, "owner"), join(dir, "handling"), join(dir, "run.json")].map(mtime).join(" ");
    if (known && known.sign === sign(known.view.turn) && now - known.at < (known.view.status === "running" ? RUNNING_MAX_AGE : WAITING_MAX_AGE)) return known.view;
    const before = sign(lastTurn(id));
    const fresh = readRun(id);
    views.set(id, { sign: before, at: now, view: fresh });
    return fresh;
  };

  const brief = (v: RunView) => {
    const known = briefs.get(v.id);
    if (known) return known;
    const prompt = briefOf(v.id);
    const note = noteOf(prompt);
    const made = { title: titleOf(prompt, v), note, plan: planOf(v.slug, prompt) };
    briefs.set(v.id, made);
    return made;
  };

  const isHeld = (owner: string | null, now: number) => {
    const open = live(now);
    return owner !== null && (open === null || open.some((s) => s.sessionId === owner));
  };

  const facts = (v: RunView, answers: Answer[], now: number): RunFacts => {
    const summary = summarize(v);
    const file = transcriptOf(v.session);
    const dir = join(ROOT, "runs", v.id, `turn-${v.turn}`);
    const isRunning = v.status === "running";
    const pulse = isRunning && file ? workerPulse(file, now) : null;
    const turnNow = (): TurnNow => {
      const startedAt = mtime(join(dir, "pid"));
      const last = pulse?.last ?? null;
      return { startedAt, last: last && last.at >= startedAt ? last : null, spokeAt: pulse?.spokeAt ?? null, steps: stepsOf(tasksSince(v.session, startedAt)) };
    };
    return {
      view: v,
      summary,
      title: brief(v).title,
      startedAt: Date.parse(v.startedAt),
      finishedAt: isRunning ? null : mtime(join(dir, "exit")) || summary.activeAt,
      pace: pulse?.recent ?? 0,
      turnNow: isRunning ? turnNow() : null,
      answers: countOf(answers),
      queued: !isRunning && hasQueued(v.id),
      isHeld: isHeld(v.owner, now),
      subs: summary.agents.map((a) => {
        const p = file ? subPulse(join(file.replace(/\.jsonl$/, "/subagents"), `${a.id}.jsonl`), now) : null;
        return { id: a.id, role: shorten(roleOf(a.type, a.description), 60), title: redact(a.description), now: p?.last?.text ?? shorten(a.doing), isRunning: isRunning && a.isRunning, calls: p?.calls ?? 0, startedAt: p?.startedAt ?? a.activeAt, activeAt: a.activeAt };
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
          const answers = answersOf(v, now);
          return [{ view: v, job: toJob(facts(v, answers, now), now, stillPath), note, plan, answers }];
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

  const askOf = (session: string, status: ChatStatus): OpenAsk | null => {
    const file = transcriptOf(session);
    if (!file) return null;
    const sign = `${status} ${statSync(file).size}`;
    const known = questions.get(session);
    if (known?.sign === sign) return known.ask;
    const ask = openAskIn(tailLines(file), status);
    questions.set(session, { sign, ask });
    return ask;
  };

  const asks = (runs: OpenRun[], now: number): Map<string, ChatAsk> => {
    const { sources, scope } = loadProfile();
    if (!sources.claudeCode) return new Map();
    const workers = new Set(runs.map((r) => r.view.session));
    const isOwn = (cwd: string) => scope === "global" || cwd === ROOT || cwd.startsWith(`${ROOT}/`);
    return new Map(
      (live(now) ?? []).flatMap((s): [string, ChatAsk][] => {
        if (workers.has(s.sessionId) || !isOwn(s.cwd)) return [];
        const status = statusNow(s);
        const ask = askOf(s.sessionId, status === "busy" || status === "waiting" ? status : "idle");
        return ask ? [[s.sessionId, { ...ask, text: redact(ask.text), desktopId: s.desktopId }]] : [];
      }),
    );
  };

  const one = (id: string, now: number): OpenRun | null => open(now).find((r) => r.view.id === id) ?? null;

  return { open, one, asks, chatName, seesChats: (now: number) => live(now) !== null, forget: (id: string) => void views.delete(id) };
}

export type Reader = ReturnType<typeof createReader>;
