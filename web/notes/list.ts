import type { NoteKind, NoteRow, NotesBody, NoteStatus } from "../../lib/web/types.ts";
import { dayName, daysAgo, localDay, plural } from "../format.ts";

export const KIND: Record<NoteKind, string> = { todo: "To do", decision: "Decision", idea: "Idea", fact: "Fact", feedback: "Feedback", meeting: "Meeting", seed: "Seed" };
const TAB: Record<NoteKind, string> = { todo: "To do", decision: "Decisions", idea: "Ideas", fact: "Facts", feedback: "Feedback", meeting: "Meetings", seed: "Seeds" };
const ORDER: NoteKind[] = ["todo", "decision", "idea", "fact", "feedback", "meeting", "seed"];
const ALWAYS = 5;

export type NoteState = "open" | "kept" | "closed";
const KEPT: readonly NoteKind[] = ["fact", "decision"];
const isRunning = (s: NoteStatus) => s !== "done" && s !== "dropped";

export function stateOf({ kind, status, due }: NoteRow): NoteState {
  if (KEPT.includes(kind) && !due && status !== "dropped") return "kept";
  return isRunning(status) ? "open" : "closed";
}
export const isOpen = (n: NoteRow) => stateOf(n) === "open";

export type Move = "done" | "drop" | "reopen";
export const MOVES: Record<Move, { label: string; said: string; to: NoteStatus; from: readonly NoteState[] }> = {
  done: { label: "Done", said: "done", to: "done", from: ["open"] },
  drop: { label: "Drop", said: "dropped", to: "dropped", from: ["open", "kept"] },
  reopen: { label: "Reopen", said: "open again", to: "open", from: ["closed"] },
};
export const MOVE_ORDER: Move[] = ["done", "drop", "reopen"];

export type Changes = NotesBody["changes"];
export const changesFor = (move: Move, notes: NoteRow[]): Changes => notes.filter((n) => MOVES[move].from.includes(stateOf(n))).map((n) => ({ file: n.file, from: n.status, to: MOVES[move].to }));
export const undoOf = (changes: Changes): Changes => changes.map((c) => ({ file: c.file, from: c.to, to: c.from }));
export const saidOf = (move: Move, count: number) => `${plural(count, "note")} ${MOVES[move].said}`;

export type Tab = { kind: NoteKind; name: string; count: number };

export const tabsOf = (notes: NoteRow[]): Tab[] =>
  ORDER.map((kind) => ({ kind, name: TAB[kind], count: notes.filter((n) => stateOf(n) !== "closed" && n.kind === kind).length })).filter((t, i) => i < ALWAYS || t.count);

export type When = { text: string; isLate: boolean };

export function whenOf(note: NoteRow, now: number): When {
  if (!note.due || !isOpen(note)) return { text: dayName(localDay(note.date), now), isLate: false };
  const days = daysAgo(localDay(note.due), now);
  if (days > 0) return { text: `${plural(days, "day")} late`, isLate: true };
  return { text: days === -1 ? "Tomorrow" : dayName(localDay(note.due), now), isLate: false };
}

export function groups(notes: NoteRow[], kind: NoteKind | null): { due: NoteRow[]; recent: NoteRow[]; kept: NoteRow[]; closed: NoteRow[] } {
  const mine = notes.filter((n) => kind === null || n.kind === kind);
  const open = mine.filter(isOpen);
  return { due: open.filter((n) => n.due).sort((a, b) => a.due!.localeCompare(b.due!)), recent: open.filter((n) => !n.due), kept: kind ? mine.filter((n) => stateOf(n) === "kept") : [], closed: mine.filter((n) => stateOf(n) === "closed") };
}

export function heading(notes: NoteRow[], today: string): { title: string; more: string } {
  const open = notes.filter(isOpen);
  const due = open.filter((n) => n.due && n.due <= today).length;
  const late = open.filter((n) => n.due && n.due < today).length;
  if (!due) return { title: "Nothing is due.", more: open.length ? `${plural(open.length, "note")} ${open.length === 1 ? "is" : "are"} open.` : "No note is open." };
  const title = `${plural(due, "note")} ${due === 1 ? "is" : "are"} due.`;
  if (due === 1) return { title, more: late ? "It is late." : "It is due today." };
  return { title, more: late === due ? "All of them are late." : late ? `${late} of them ${late === 1 ? "is" : "are"} late.` : "None of them is late." };
}
