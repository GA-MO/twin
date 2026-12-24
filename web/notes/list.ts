import { MEDIA_KINDS, type MediaKind, type NoteKind, type NoteRow, type NotesBody, type NoteStatus } from "../../lib/web/types.ts";
import type { Stage } from "../../lib/stages.ts";
import { dayName, daysAgo, localDay, plural } from "../format.ts";

const KIND: Record<NoteKind, string> = { todo: "To do", decision: "Decision", idea: "Idea", fact: "Fact", feedback: "Feedback", meeting: "Meeting", seed: "Seed" };
const TAB: Record<NoteKind, string> = { todo: "To do", decision: "Decisions", idea: "Ideas", fact: "Facts", feedback: "Feedback", meeting: "Meetings", seed: "Seeds" };
const ORDER: NoteKind[] = ["todo", "decision", "idea", "fact", "feedback", "meeting", "seed"];
const ALWAYS = 5;

export type NoteState = "open" | "kept" | "closed";
const KEPT: readonly NoteKind[] = ["fact", "decision"];
const isRunning = (s: NoteStatus) => s !== "done" && s !== "dropped";

export function stateOf({ kind, status, due, waiting }: NoteRow): NoteState {
  const isWaiting = waiting !== null && isRunning(status);
  if (KEPT.includes(kind) && !due && !isWaiting && status !== "dropped") return "kept";
  return isRunning(status) ? "open" : "closed";
}
const isOpen = (n: NoteRow) => stateOf(n) === "open";

export type Move = "done" | "drop" | "reopen";
export const MOVES: Record<Move, { label: string; said: string; to: NoteStatus; from: readonly NoteState[] }> = {
  done: { label: "Done", said: "done", to: "done", from: ["open"] },
  drop: { label: "Drop", said: "dropped", to: "dropped", from: ["open", "kept"] },
  reopen: { label: "Reopen", said: "open again", to: "open", from: ["closed"] },
};
export const MOVE_ORDER: Move[] = ["drop", "done", "reopen"];

export type Changes = NotesBody["changes"];
export const changesFor = (move: Move, notes: NoteRow[]): Changes => notes.filter((n) => MOVES[move].from.includes(stateOf(n))).map((n) => ({ file: n.file, from: n.status, to: MOVES[move].to }));
export const undoOf = (changes: Changes): Changes => changes.map((c) => ({ file: c.file, from: c.to, to: c.from }));
export const saidOf = (move: Move, count: number) => `${plural(count, "note")} ${MOVES[move].said}`;

export type Tab = { kind: NoteKind; name: string; count: number };

export const tabsOf = (notes: NoteRow[]): Tab[] =>
  ORDER.map((kind) => ({ kind, name: TAB[kind], count: notes.filter((n) => stateOf(n) !== "closed" && n.kind === kind).length })).filter((t, i) => i < ALWAYS || t.count);

const ATTACHED: Record<MediaKind, string> = { image: "image", video: "video", audio: "sound" };

export function attachedOf({ media }: NoteRow): string {
  const kinds = MEDIA_KINDS.filter((k) => media[k] > 0);
  const count = kinds.reduce((n, k) => n + media[k], 0);
  return count ? plural(count, kinds.length === 1 ? ATTACHED[kinds[0]!] : "file") : "";
}

export { fileUrl as mediaUrl } from "../../lib/web/urls.ts";

const OWNER = /^(owner|you)$/i;

export function waitOf(note: NoteRow, now: number): { who: string; days: number } | null {
  if (!note.waiting || stateOf(note) === "closed") return null;
  const { who, since } = note.waiting;
  return { who: OWNER.test(who) ? "you" : who, days: Math.max(0, daysAgo(localDay(since), now)) };
}

export function saidOfStage(stage: Stage, since: string, now: number): string {
  if (stage.state === "off") return stage.isSkipped ? "Not in here" : "Not there yet";
  if (stage.build === "failed") return "Build failed";
  if (stage.build === "running") return "Building";
  if (stage.checked) return `Checked ${inLine(dayName(localDay(stage.checked), now))}`;
  return stage.needsCheck ? "Not checked yet" : dayName(localDay(since), now);
}

export type When = { text: string; tone: "late" | "due" | "written" };

export function whenOf(note: NoteRow, now: number): When {
  if (!note.due || !isOpen(note)) return { text: dayName(localDay(note.date), now), tone: "written" };
  const days = daysAgo(localDay(note.due), now);
  if (days > 0) return { text: `${plural(days, "day")} late`, tone: "late" };
  if (days === 0) return { text: "Today", tone: "due" };
  return { text: days === -1 ? "Tomorrow" : dayName(localDay(note.due), now), tone: "due" };
}

const inLine = (day: string) => (/^(Today|Tomorrow|Yesterday)$/.test(day) ? day.toLowerCase() : day);

export function datedOf(note: NoteRow, now: number): string {
  const { text, tone } = whenOf(note, now);
  const day = tone === "late" ? dayName(localDay(note.due ?? note.date), now) : text;
  return `${tone === "written" ? "Written" : "Due"} ${inLine(day)}${stateOf(note) === "closed" ? `, ${note.status}` : ""}`;
}

export const aboutOf = ({ kind, project }: NoteRow) => (project ? `${KIND[kind]}, ${project}` : KIND[kind]);

export type Turn = "you" | "them" | "rest" | "kept";

export function turnOf(note: NoteRow, today: string): Turn | null {
  const state = stateOf(note);
  if (state !== "open") return state === "kept" ? "kept" : null;
  if (note.replaced) return "rest";
  if (note.waiting) return OWNER.test(note.waiting.who) ? "you" : "them";
  return note.due && note.due <= today ? "you" : "rest";
}

const NO_DUE = "9999";
type Due = Pick<NoteRow, "due">;
const reached = ({ due }: Due, today: string): Due => ({ due: due && due <= today ? due : null });
const byDue = (a: Due, b: Due) => (a.due ?? NO_DUE).localeCompare(b.due ?? NO_DUE);
const since = ({ waiting }: NoteRow) => waiting?.since ?? "";

export function groups(notes: NoteRow[], kind: NoteKind | null, today: string): Record<Turn | "closed", NoteRow[]> {
  const of = Object.groupBy(
    notes.filter((n) => kind === null || n.kind === kind),
    (n) => turnOf(n, today) ?? "closed",
  );
  return {
    you: (of.you ?? []).sort((a, b) => byDue(reached(a, today), reached(b, today)) || since(b).localeCompare(since(a))),
    them: (of.them ?? []).sort((a, b) => since(a).localeCompare(since(b))),
    rest: (of.rest ?? []).sort(byDue),
    kept: kind ? (of.kept ?? []) : [],
    closed: of.closed ?? [],
  };
}

export const TURNS: Record<Turn, string> = { you: "Your turn", them: "Waiting for others", rest: "Everything else", kept: "Kept" };

export function heading(notes: NoteRow[], today: string): string {
  const yours = notes.filter((n) => turnOf(n, today) === "you").length;
  return yours ? `${plural(yours, "note")} ${yours === 1 ? "needs" : "need"} you.` : "Nothing needs you.";
}

const plain = (name: string) => name.toLowerCase().replace(/[\s_.-]/g, "");

export function shortTitle({ title, project }: NoteRow): string {
  const at = title.indexOf(": ");
  return project && at > 0 && plain(title.slice(0, at)) === plain(project) ? title.slice(at + 2).trim() || title : title;
}

export function asideOf(note: NoteRow, turn: Turn, now: number): { who: string; when: string; isLate: boolean } {
  const { text, tone } = whenOf(note, now);
  const wait = waitOf(note, now);
  const waited = wait?.days ? plural(wait.days, "day") : "";
  const who = turn === "you" ? "" : ((turn === "them" ? wait?.who : note.project) ?? "");
  const due = tone === "late" ? text : tone === "due" ? `${who ? "due" : "Due"} ${inLine(text)}` : "";
  return { who, when: due || (turn === "you" ? waited || "Since today" : turn === "them" ? waited : ""), isLate: tone === "late" };
}
