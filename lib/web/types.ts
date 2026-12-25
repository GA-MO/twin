import type { z } from "zod";
import type { ACTIONS, Outcome } from "../actions.ts";
import type { Action } from "../decisions.ts";
import type { OwnButton } from "../buttons.ts";
import type { Lesson } from "../lessons.ts";
import type { Word } from "../ledger.ts";
import type { OwnLook } from "../looks.ts";
import type { NoteOption, NoteStep, StepCount, StoryLine } from "../note-shape.ts";
import type { Waiting } from "../notes.ts";
import type { Stage } from "../stages.ts";
import type { FrameEvent, Kept } from "./frame-talk.ts";
import type { Lang } from "../lang.ts";

export const PAGES = ["live", "projects", "notes", "growth", "profile"] as const;
export type Page = (typeof PAGES)[number];

export type Me = { name: string; lang: Lang; version: string; folder: string; canAct: boolean; build: string; look: string; looks: OwnLook[]; mods: { at: string; tabs: ModTab[]; asks: ModAsking[]; buttons: OwnButton[] } };

export type Idea = { text: string; detail: string };

export type ModAsking = { id: string; title: string; wants: string; at: number };

export type AskThen = { kind: "reply"; body: AnswerBody; label: string } | { kind: "push"; head: string } | { kind: "update" } | { kind: "chat"; text: string } | { kind: "link"; url: string } | { kind: "own"; page: string; action: string; input?: unknown } | ({ kind: "draft" } & DraftBody) | { kind: "drop-draft"; page: string };

export type DraftBody = { page: string; letter: string | null; agreed: { files: string[]; seen: string } | null };

export type AskWindow = { from: string | null; face: string | null; title: string; body: string; quote: string | null; yes: string; then: AskThen };

export type OpenTo = z.output<(typeof ACTIONS)["open"]["input"]>;

export type DoResult = { kind: "done"; outcome: Outcome; undo: { id: string; action: string } | null; isRefused?: boolean } | { kind: "open"; to: OpenTo } | { kind: "toast"; text: string } | { kind: "ask"; ask: AskWindow };

export type DoBody = { page: string; action: string; input: unknown; isPressed: boolean; isConfirmed: boolean };

export type ModTab = { name: string; title: string; hasWidgets: boolean; stamp: string; uses: string[]; can: string[]; paused: { why: string; since: number; file: string; worked: string | null } | null; draft: { page: { name: string; title: string | null }; letters: string[]; drawn: Record<string, string>; first: string | null; state: "empty" | "drawing" | "ready" | "own" } | null };


export type ModMessage = { ok: true; data: Record<string, unknown> } | { ok: false; why: string } | { kind: "event"; event: FrameEvent } | { kind: "from"; at: number } | { kind: "notice"; why: string } | ({ kind: "store" } & Kept);

export type StoreBody = { page: string; set: Record<string, unknown>; gone: string[] };

export type JobState = "working" | "asking" | "stuck" | "paused" | "ship" | "done";

export type LockPick = { id: string; part: string; options: { name: string; why: string; image: string | null }[] };

export type Need =
  | { kind: "question"; text: string; list: string[]; answers: string[] }
  | { kind: "approve"; text: string; gates: string[] }
  | { kind: "pick"; text: string; locks: LockPick[] }
  | { kind: "stuck"; text: string; canReply: boolean }
  | { kind: "land"; text: string };

export type Sub = { id: string; role: string; title: string; now: string; isRunning: boolean; calls: number; startedAt: number; activeAt: number };

export type Did = { text: string; at: number };

export type Steps = { title: string | null; done: number; of: number };

export type AnswerCount = { twin: number; you: number; unknown: number; changed: number };

export type Job = {
  id: string;
  turn: number;
  project: string;
  title: string;
  state: JobState;
  now: string;
  last: Did | null;
  steps: Steps | null;
  answers: AnswerCount;
  need: Need | null;
  startedAt: number;
  activeAt: number;
  finishedAt: number | null;
  isQuiet: boolean;
  pace: number;
  subs: Sub[];
  landing: { in: string | null; next: string | null };
};

export type ChatAsk = { kind: "question" | "plan" | "permission" | "error"; text: string; more: number; at: number; desktopId: string | null };

export type Chat = { id: string; name: string; isOpen: boolean; ask: ChatAsk | null; jobs: Job[] };

export type LiveData = { chats: Chat[]; seesChats: boolean };

export type ReportRow = { label: string; lines: string[] };

export type Spoken = { text: string; list: string[] };

export type Brief = { goal: string; rows: ReportRow[]; more: string; then: { at: number; gates: string[]; said: Spoken | null }[] };

export type JobDetail = { job: Job; brief: Brief | null; branch: string; rows: ReportRow[]; plan: { title: string; html: string } | null; answers: Answer[] };

export type Answer = { turn: number; at: number; by: "twin" | "you" | null; gates: string[]; asked: Spoken | null; reported: Spoken | null; said: Spoken | null; changed: { at: number; said: string } | null };

export type ProjectCard = { project: string; job: Job; more: number; plan: string | null };

export type NextStep = { text: string; tag: "Late" | "Next" | "To do" | "Idea"; days: number | null; note: string | null };

export type ProjectRow = { project: string; days: number[]; next: NextStep | null };

export type RepoRow = { project: string; branch: string; dirty: number; ahead: number; lastCommitDays: number | null; hasSession: boolean };

export type ProjectsData = { cards: ProjectCard[]; rows: ProjectRow[]; from: number; repos: RepoRow[] | null };

export type NoteKind = "idea" | "todo" | "decision" | "fact" | "meeting" | "seed" | "feedback";

export type NoteStatus = "open" | "thinking" | "started" | "done" | "dropped";

export const MEDIA_KINDS = ["image", "video", "audio"] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

export type Media = { name: string; kind: MediaKind; at: number; isPlaced: boolean };

export type Doc = { name: string; kind: "pdf" | "html" | "csv"; at: number; size: number };

export type Sheet = { rows: string[][]; of: number; isTooLarge?: true };

export type NoteStages = { list: Stage[]; commits: string[]; lost: string[]; since: string; readAt: number | null };

export type NoteRow = { file: string; title: string; kind: NoteKind; status: NoteStatus; project: string | null; date: string; due: string | null; waiting: Waiting | null; next: string | null; steps: StepCount | null; replaced: string | null; stages: NoteStages | null; changedAt: number; media: Record<MediaKind, number>; mediaStamp: string };

export type NotesData = { today: string; notes: NoteRow[]; jobs: { note: string; job: Job }[]; problems: { file: string; problem: string }[] };

export type NoteOptionRow = NoteOption & { label: string; title: string };

export type NoteParts = { lead: string; diagram: string; next: string | null; options: NoteOptionRow[]; steps: NoteStep[]; story: StoryLine[] };

export type NoteDetail = { note: NoteRow; source: string | null; parts: NoteParts | null; html: string; media: Media[]; more: number; docs: Doc[]; mentions: string[] };

export type SearchHit = { file: string; line: string };

export type Failure = { collector: string; why: string; at: number };

export type Connection = { id: string; name: string; what: string; lastUsed: number | null } & ({ state: "on" } | { state: "off"; collector: string; blocked: string | null } | { state: "failed"; failed: Failure });

export type SkillRow = { name: string; title: string; trigger: string | null; uses: number | null; isOwn: boolean; failed: Failure | null };

export type MayColumn = { title: "Does it quietly" | "Does it, then tells you" | "Asks you first" | "Never"; items: { text: string; when: string[]; tag: string | null }[] };

export type NotesCopy = { state: "saved"; at: number } | { state: "failed"; at: number | null; why: string } | { state: "local" };

export type CodeCopy = { state: "same"; at: number } | { state: "ahead"; at: number; commits: number; head: string; to: string; canPush: boolean } | { state: "none" };

export type Known = { topic: string; sure: number };

export type NextVersion = { version: string | null; changes: string[]; hold: "own-commits" | "own-edits" | null };

export type Engine = { version: string; changes: string[]; next: NextVersion | null; check: { at: number | null; failed: boolean } | null };

export type SelfPart = { title: string; html: string };

export type ProfileData = { since: string | null; saved: { notes: NotesCopy; code: CodeCopy }; known: Known[]; connections: Connection[]; skills: SkillRow[]; may: MayColumn[]; problems: string[]; usage: "counting" | "ready" | "no-consent" };

export type Week = { from: string; to: string; runs: number; right: number; wrong: number; more: number };

export type Round = { date: string; what: string[] } & ({ word: "early"; daysLeft: number } | { word: Word; before: number | null; after: number | null });

export type WorkKind = { kind: string; runs: number; right: number };

export type Fix = { keys: string[]; lesson: string | null; title: string; change: string; check: string };

export type Teach = { file: string; title: string; words: string };

export type GrowthData = { weeks: Week[]; word: Word; rounds: Round[]; weakest: WorkKind[]; did: { action: Action; count: number }[]; changed: number; asked: number[]; trust: { made: number; changed: number }; lessons: Lesson[]; again: { week: number; before: number }; fixes: Fix[]; teach: Teach[] };

export type Decided = { id: string; at: number; action: Action; run: string | null; project: string | null; title: string; asked: Spoken | null; reported: Spoken | null; gates: string[]; said: Spoken | null; changed: { at: number; said: string } | null };

export type PageData = { live: LiveData; projects: ProjectsData; notes: NotesData; growth: GrowthData; profile: ProfileData };

export type FeedMessage<P extends Page> = { ok: true; data: PageData[P] } | { ok: false; why: string };

export type Reply = { kind: "text"; text: string } | { kind: "approve" } | { kind: "pick"; picks: Record<string, string>; text: string };

export type AnswerBody = { run: string; turn: number; reply: Reply };

export type CollectorBody = { name: string; act: "on" | "retry" };

export type NotesBody = { changes: { file: string; from: NoteStatus; to: NoteStatus }[] };

export type FixBody = { keys: string[]; act: "decline" | "restore" };
export type LessonBody = { id: string; act: "remove" } | { id: string; act: "restore"; removedAt: string | null };

export type PushBody = { head: string };

export type LookBody = { look: string };
export type UpdateBody = Record<string, never>;

export type ActResult = { ok: true } | { ok: false; why: string; moved: boolean };
