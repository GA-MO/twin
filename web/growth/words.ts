import type { Lesson } from "../../lib/lessons.ts";
import type { Decided, FirstJob, GrowthData, Round, Week } from "../../lib/web/types.ts";
import { dayName, daysAgo, localDay, plural } from "../format.ts";

const KINDS: Record<string, string> = {
  bug: "Bugs",
  build: "Builds",
  ci: "Pipelines",
  deps: "Updates",
  design: "Design",
  feature: "Features",
  feel: "Motion",
  plan: "Plans",
  release: "Releases",
  ui: "UI fixes",
  "ui-figma": "Figma",
  "ui-redo": "Redoing UI",
  "ui-vibe": "Own UI",
};
export const kindName = (kind: string) => KINDS[kind] ?? kind;

export const share = (w: Pick<Week, "runs" | "right">) => (w.runs ? Math.round((100 * w.right) / w.runs) : null);

const TITLES: Record<GrowthData["word"], string> = { better: "did better this week", worse: "slipped this week", unclear: "held steady this week", thin: "has had too few jobs to compare" };

export function headline({ weeks, word }: Pick<GrowthData, "weeks" | "word">, name: string): { title: string; more: string } {
  const now = weeks.at(-1);
  const before = weeks.at(-2);
  if (!now?.runs) return { title: `No jobs for ${name} this week.`, more: before?.runs ? `Last week ${before.right} of ${plural(before.runs, "job")} needed nothing more from you.` : "" };
  const than = !before?.runs || !(now.wrong || before.wrong) ? "" : now.wrong === before.wrong ? ", the same as last week" : `, ${now.wrong > before.wrong ? "up" : "down"} from ${before.wrong}`;
  return { title: `${name} ${TITLES[word]}.`, more: `${now.right} of ${plural(now.runs, "job")} needed nothing more from you. It got ${now.wrong || "none"} wrong${than}.` };
}

export function resultOf(round: Round): string {
  if (round.word === "early") return round.daysLeft <= 1 ? "Known tomorrow" : `Known in ${round.daysLeft} days`;
  if (round.word === "thin" || round.before === null || round.after === null) return "Too few jobs to tell";
  return `${round.before}% to ${round.after}%`;
}

export const verdictOf = (round: Round) => ({ better: "Better", worse: "Worse", unclear: "Too close to call", thin: "", early: "" })[round.word];

export const improvePrompt = (title: string) => `Improve: fix only this draft from state/reflect/proposals.json: "${title}"`;

export const draftPrompt = ({ id, mistake }: Pick<Lesson, "id" | "mistake">) => `Improve: draft a fix for one repeated mistake, "${mistake}" (cause ${id} in state/reflect/tags.jsonl). Show me the draft before you change anything.`;
export const teachPrompt = (file: string) => `Improve: handle only this feedback note: notes/${file}`;

export const FULL_DAYS = 14;

export const timesSaid = ({ events }: Pick<Lesson, "events">) => events.filter((e) => e.kind === "said").length;

export const cameBack = ({ events }: Pick<Lesson, "events">) => events.some((e, i) => e.kind === "changed" && events.slice(i + 1).some((after) => after.kind === "said"));

export const titleOf = ({ isLearned, habit, mistake }: Pick<Lesson, "isLearned" | "habit" | "mistake">) => (isLearned ? habit : mistake);

export const daysOf = ({ days }: Pick<Lesson, "days">) => `${days} of ${FULL_DAYS} days`;

export function standing(l: Lesson): string {
  if (l.isLearned) return plural(l.days, "day");
  if (cameBack(l)) return "Came back";
  const times = timesSaid(l);
  return times === 1 ? "Said once" : `Said ${times} times`;
}

export function learnedLine(learned: number, all: number, name: string): { count: string; rest: string } {
  if (!all) return { count: "Nothing", rest: " taught yet." };
  if (!learned) return all === 1 ? { count: "The one thing", rest: ` you taught ${name} has not stuck yet.` } : { count: "None", rest: ` of the ${all} things you taught ${name} has stuck yet.` };
  if (learned === all) return { count: `${all === 1 ? "The one thing" : `All ${all} things`}`, rest: ` you taught ${name} ${all === 1 ? "has" : "have"} stuck.` };
  return { count: `${learned}`, rest: ` of the ${all} things you taught ${name} ${learned === 1 ? "has" : "have"} stuck.` };
}

export const byTimes = (lessons: Lesson[]) => lessons.toSorted((a, b) => timesSaid(b) - timesSaid(a) || a.days - b.days);

export type Point = { x: number; y: number; week: Week; percent: number };

const PAD = { top: 12, floor: 26 };
const LEAST_SPAN = 30;

export function pointsOf(weeks: Week[]): Point[] {
  const start = weeks.findIndex((w) => w.runs);
  if (start < 0) return [];
  const shown = weeks.slice(start);
  const shares = shown.flatMap((w) => share(w) ?? []);
  const high = Math.max(...shares);
  const low = Math.min(...shares, high - LEAST_SPAN);
  return shown.flatMap((week, i) => {
    const percent = share(week);
    if (percent === null) return [];
    return [{ x: shown.length < 2 ? 100 : (100 * i) / (shown.length - 1), y: PAD.top + ((high - percent) / (high - low)) * (100 - PAD.top - PAD.floor), week, percent }];
  });
}

const HANDLE = 0.45;

export const curve = (points: Point[]) =>
  points
    .map((p, i) => {
      const from = points[i - 1];
      if (!from) return `M${p.x} ${p.y}`;
      const reach = (p.x - from.x) * HANDLE;
      return `C${from.x + reach} ${from.y} ${p.x - reach} ${p.y} ${p.x} ${p.y}`;
    })
    .join("");

const cubic = (a: number, b: number, c: number, d: number, t: number) => (1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t ** 2 * c + t ** 3 * d;

function heightAt(points: Point[], x: number): number {
  const next = points.findIndex((p) => p.x >= x);
  const [from, to] = [points[next - 1], points[next]];
  if (!to) return points.at(-1)?.y ?? 0;
  if (!from) return to.y;
  const u = (x - from.x) / (to.x - from.x);
  let [low, high] = [0, 1];
  for (let i = 0; i < 24; i++) {
    const t = (low + high) / 2;
    if (cubic(0, HANDLE, 1 - HANDLE, 1, t) < u) low = t;
    else high = t;
  }
  return cubic(from.y, from.y, to.y, to.y, low);
}

export function placeOf(date: string, points: Point[]): { x: number; y: number } | null {
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last || first === last || date < first.week.to || date > last.week.to) return null;
  const span = daysAgo(localDay(first.week.to), localDay(last.week.to));
  const x = first.x + ((last.x - first.x) * daysAgo(localDay(first.week.to), localDay(date))) / span;
  return { x, y: heightAt(points, x) };
}

type Action = Decided["action"];
export type Kind = Action | "all" | "check";

export const KINDS_DONE = ["answer", "approve", "close", "dispatch"] as const satisfies Action[];
export const kindIn = (text: string | null): Kind | null => (text === "all" || text === "check" ? text : (KINDS_DONE.find((k) => k === text) ?? null));
export const isKind = (d: Pick<Decided, "action" | "asked">, kind: Kind) => kind === "all" || (kind === "check" ? d.action === "answer" && d.asked !== null : d.action === kind);
export const total = (did: GrowthData["did"]) => did.reduce((n, d) => n + d.count, 0);

export const DEEDS: Record<Action, string> = { answer: "Answered", approve: "Approved", close: "Closed", dispatch: "Sent out" };

const GATES: Record<string, string> = { push: "the push", "shared-write": "a change others will see", delete: "a delete" };
export function approvedOf(gates: string[]): string {
  const words = gates.map((g) => GATES[g] ?? g);
  return words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words.at(-1)}` : (words[0] ?? "it");
}

export const momentOf = (at: number, now: number) => `${dayName(at, now)}, ${new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

export const whenOf = (at: number, now: number) => momentOf(at, now).replace(", ", " at ").replace(/^(Today|Yesterday|Tomorrow)/, (d) => d.toLowerCase());

export function firstJobLine(job: FirstJob | null, name: string, now: number): { title: string; more: string } {
  if (!job) return { title: "Nothing to show yet.", more: `Send ${name} a job in Claude, and tell it when something is wrong. This page shows what it learned from you.` };
  const what = `“${job.title}” in ${job.project}`;
  switch (job.state) {
    case "working":
      return { title: "The first job is still running.", more: `${what} shows up here ${job.withinHours === null ? `after it is done and you ask ${name} in Claude to refresh this page. It is not refreshing by itself` : `within ${job.withinHours} hours after it is done`}.` };
    case "stopped":
      return { title: "The first job stopped before it was done.", more: `Ask ${name} in Claude to carry on with ${what}.` };
    case "done": {
      const isSettled = job.settlesAt <= now;
      const wait = isSettled ? `${what} is no longer running.` : `${what} is no longer running. ${name} waits ${job.waitHours} hours to see if you send it back.`;
      if (job.showsBy !== null) return { title: `The first job shows up ${whenOf(job.showsBy, now).replace(" at ", " by about ")}.`, more: isSettled ? `${wait} ${name} counts it on its next round.` : wait };
      return { title: "Nothing to show yet.", more: `${wait} This page is not refreshing by itself, so ask ${name} in Claude to refresh it${isSettled ? "" : ` ${whenOf(job.settlesAt, now).replace(" at ", " after ")}`}.` };
    }
  }
}

export function changedOf(all: Pick<Decided, "changed">[]): string {
  const n = all.filter((d) => d.changed).length;
  return n ? `You changed ${n} of them.` : "You changed none of them.";
}

export const changePrompt = ({ title, run, action }: Pick<Decided, "title" | "run" | "action">) => `About "${title}"${run ? ` (${run})` : ""}: change what you ${{ answer: "answered", approve: "approved", close: "closed", dispatch: "sent out" }[action]}. `;
