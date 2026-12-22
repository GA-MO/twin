export const PAGES = ["live", "projects", "notes", "profile"] as const;
export type Page = (typeof PAGES)[number];

export type Me = { name: string; folder: string; canAct: boolean };

export type JobState = "working" | "asking" | "stuck" | "ship" | "done";

export type LockPick = { id: string; part: string; options: { name: string; why: string; image: string | null }[] };

export type Need =
  | { kind: "question"; text: string; list: string[]; answers: string[] }
  | { kind: "approve"; text: string; gates: string[] }
  | { kind: "pick"; text: string; locks: LockPick[] }
  | { kind: "stuck"; text: string; canReply: boolean };

export type Sub = { id: string; role: string; title: string; now: string; isRunning: boolean; calls: number; startedAt: number; activeAt: number };

export type Job = {
  id: string;
  turn: number;
  project: string;
  title: string;
  state: JobState;
  now: string;
  need: Need | null;
  startedAt: number;
  activeAt: number;
  finishedAt: number | null;
  isQuiet: boolean;
  pace: number;
  subs: Sub[];
  commits: number;
};

export type Chat = { id: string; name: string; isOpen: boolean; jobs: Job[] };

export type LiveData = { chats: Chat[] };

export type ReportRow = { label: string; lines: string[] };

export type JobDetail = { job: Job; branch: string; rows: ReportRow[]; plan: { title: string; html: string } | null };

export type ProjectCard = { project: string; job: Job; more: number; plan: string | null };

export type NextStep = { text: string; tag: "Late" | "Next" | "To do" | "Idea"; days: number | null; note: string | null };

export type ProjectRow = { project: string; days: number[]; next: NextStep | null };

export type RepoRow = { project: string; branch: string; dirty: number; ahead: number; lastCommitDays: number | null; hasSession: boolean };

export type ProjectsData = { cards: ProjectCard[]; rows: ProjectRow[]; from: number; repos: RepoRow[] | null };

export type NoteKind = "idea" | "todo" | "decision" | "fact" | "meeting" | "seed" | "feedback";

export type NoteStatus = "open" | "thinking" | "started" | "done" | "dropped";

export const MEDIA_KINDS = ["image", "video", "audio"] as const;

export type MediaKind = (typeof MEDIA_KINDS)[number];

export type Media = { name: string; kind: MediaKind; at: number };

export type NoteRow = { file: string; title: string; kind: NoteKind; status: NoteStatus; project: string | null; date: string; due: string | null; changedAt: number; media: Record<MediaKind, number>; mediaStamp: string };

export type NotesData = { today: string; notes: NoteRow[]; jobs: { note: string; job: Job }[]; problems: { file: string; problem: string }[] };

export type NoteDetail = { note: NoteRow; source: string | null; html: string; media: Media[]; more: number };

export type SearchHit = { file: string; line: string };

export type Failure = { collector: string; why: string; at: number };

export type Connection = { id: string; name: string; what: string; lastUsed: number | null } & ({ state: "on" } | { state: "off"; collector: string; blocked: string | null } | { state: "failed"; failed: Failure });

export type SkillRow = { name: string; title: string; trigger: string | null; uses: number | null; isOwn: boolean; failed: Failure | null };

export type MayColumn = { title: "Does it quietly" | "Does it, then tells you" | "Asks you first" | "Never"; items: { text: string; when: string[]; tag: string | null }[] };

export type ProfileData = { connections: Connection[]; skills: SkillRow[]; may: MayColumn[]; problems: string[]; usage: "counting" | "ready" | "no-consent" };

export type PageData = { live: LiveData; projects: ProjectsData; notes: NotesData; profile: ProfileData };

export type FeedMessage<P extends Page> = { ok: true; data: PageData[P] } | { ok: false; why: string };

export type Reply = { kind: "text"; text: string } | { kind: "approve" } | { kind: "pick"; picks: Record<string, string>; text: string };

export type AnswerBody = { run: string; turn: number; reply: Reply };

export type CollectorBody = { name: string; act: "on" | "retry" };

export type NotesBody = { changes: { file: string; from: NoteStatus; to: NoteStatus }[] };

export type ActResult = { ok: true } | { ok: false; why: string; moved: boolean };
