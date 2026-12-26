import { type RunStart, runStarts } from "../dispatch.ts";
import { type Note, readNotes } from "../notes.ts";
import { readPlanNext, readRepos } from "../repos.ts";
import type { OpenRun } from "./read.ts";
import type { Job, JobState, NextStep, ProjectCard, ProjectRow, ProjectsData } from "./types.ts";

export const DAYS = 30;
const ROWS = 7;
const DAY = 86_400_000;
const OPEN: readonly string[] = ["open", "thinking", "started"];
const ORDER: Record<JobState, number> = { asking: 0, stuck: 1, ship: 2, done: 3, working: 4, paused: 5 };

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
const daysBetween = (from: number, to: number) => Math.round((midnight(to) - midnight(from)) / DAY);

const byNeed = (a: Job, b: Job) => ORDER[a.state] - ORDER[b.state] || (a.finishedAt ?? a.startedAt) - (b.finishedAt ?? b.startedAt);

export function cardsOf(runs: OpenRun[]): ProjectCard[] {
  const byProject = Map.groupBy(runs, (r) => r.view.project);
  return [...byProject.values()]
    .map((own) => {
      const [first] = own.toSorted((a, b) => byNeed(a.job, b.job));
      return { project: first!.view.project, job: first!.job, more: own.length - 1, plan: first!.view.slug.startsWith("plan-") ? first!.plan : null };
    })
    .sort((a, b) => byNeed(a.job, b.job));
}

const withoutProject = (title: string, project: string) => (title.toLowerCase().startsWith(`${project.toLowerCase()}:`) ? title.slice(project.length + 1).trim() : title);
const tidyPlan = (text: string) => text.replace(/^\/go\s+/, "").replace(/\s*(?:ตาม|\bper|\bfollowing|\baccording to) docs\/plans\/\S+\s*$/, "").replaceAll("`", "");

export function nextStep(project: string, notes: Note[], plans: Map<string, string>, now: number): NextStep | null {
  const own = notes.filter((n) => n.project === project && OPEN.includes(n.status));
  const [todo] = own.filter((n) => n.kind === "todo").sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999") || b.file.localeCompare(a.file));
  if (todo) {
    const days = todo.due ? daysBetween(Date.parse(`${todo.due}T00:00:00`), now) : null;
    return { text: withoutProject(todo.title, project), tag: days !== null && days > 0 ? "Late" : "To do", days, note: todo.file };
  }
  const plan = plans.get(project);
  if (plan) return { text: tidyPlan(plan), tag: "Next", days: null, note: null };
  const idea = own.findLast((n) => n.kind === "idea");
  return idea ? { text: withoutProject(idea.title, project), tag: "Idea", days: null, note: idea.file } : null;
}

export function workDays(starts: RunStart[], now: number): Map<string, number[]> {
  const days = new Map<string, number[]>();
  for (const { project, startedAt } of starts) {
    const day = DAYS - 1 - daysBetween(Date.parse(startedAt), now);
    if (!(day >= 0 && day < DAYS)) continue;
    const row = days.get(project) ?? Array.from({ length: DAYS }, () => 0);
    row[day]!++;
    days.set(project, row);
  }
  return days;
}

export function rowsOf(starts: RunStart[], working: string[], notes: Note[], plans: Map<string, string>, now: number): ProjectRow[] {
  const isWorking = (project: string) => Number(working.includes(project));
  const total = (row: number[]) => row.reduce((a, b) => a + b, 0);
  return [...workDays(starts, now)]
    .sort(([a, x], [b, y]) => isWorking(b) - isWorking(a) || total(y) - total(x) || a.localeCompare(b))
    .slice(0, ROWS)
    .map(([project, row]) => ({ project, days: row, next: nextStep(project, notes, plans, now) }));
}

export function projectsData(runs: OpenRun[], now: number): ProjectsData {
  return {
    cards: cardsOf(runs),
    rows: rowsOf(runStarts(), runs.flatMap((r) => (r.job.state === "working" ? [r.view.project] : [])), readNotes().notes, readPlanNext(), now),
    from: midnight(now - (DAYS - 1) * DAY),
    repos: readRepos()?.map(({ name, remote: _remote, ...r }) => ({ project: name, ...r })) ?? null,
  };
}
