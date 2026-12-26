import { z } from "zod";
import { collectorNames, readFragments } from "./collector.ts";
import { badLooks, isDraft, readPages } from "./mods.ts";
import { MINUTES, type OpenContext, SECONDS } from "./open/define.ts";
import { Lesson } from "./open/growth.ts";
import { readOpen } from "./open/index.ts";
import { Job } from "./open/jobs.ts";
import { Meeting } from "./open/meetings.ts";
import { Note } from "./open/notes.ts";
import { Project } from "./open/projects.ts";
import { Todo } from "./open/todo.ts";
import { loadProfile } from "./profile.ts";
import { localDate } from "./web/notes.ts";

const SOON_MS = 20 * 60_000;
const IDLE_DAYS = 3;

const OfJob = z.object({ job: Job });
const OfNote = z.object({ note: Note });
const OfTodo = z.object({ todo: Todo });
const OfProject = z.object({ project: Project });
const OfLesson = z.object({ lesson: Lesson });
const Ran = z.object({ name: z.string(), title: z.string(), status: z.enum(["ok", "off", "error"]), why: z.string().nullable(), at: z.number() });
const OfCollector = z.object({ collector: Ran });
const PausedMod = z.object({ kind: z.string(), name: z.string(), why: z.string() });
export type PausedMod = z.infer<typeof PausedMod>;

export const EVENTS = {
  "job.started": OfJob,
  "job.asks": OfJob,
  "job.stuck": OfJob,
  "job.done": OfJob,
  "job.closed": OfJob,
  "note.added": OfNote,
  "note.changed": OfNote,
  "note.due": OfNote,
  "todo.added": OfTodo,
  "todo.cleared": OfTodo,
  "meeting.soon": z.object({ meeting: Meeting }),
  "project.pushed": OfProject,
  "project.idle": OfProject,
  "lesson.again": OfLesson,
  "lesson.held": OfLesson,
  "collector.ok": OfCollector,
  "collector.failed": OfCollector,
  "update.ready": z.object({ version: z.string() }),
  "mod.paused": z.object({ mod: PausedMod }),
  "look.changed": z.object({ look: z.string() }),
  "day.started": z.object({ date: z.string() }),
} as const;

export type EventName = keyof typeof EVENTS;
export type OwnEventName = `my:${string}`;
type Stamp = { id: string; at: number };
export type EventOf<E extends EventName | OwnEventName> = Stamp & (E extends EventName ? { name: E } & z.infer<(typeof EVENTS)[E]> : { name: E; from: string; data: unknown });

const OWN_EVENT = /^my:[a-z0-9][a-z0-9.-]{0,59}$/;
export const isOwnEvent = (name: string): name is OwnEventName => OWN_EVENT.test(name);
export const isEvent = (name: string) => Object.hasOwn(EVENTS, name) || isOwnEvent(name);

export type Happened = { name: EventName; key: string; about: string; data: Record<string, unknown> };

type Watch<Now, Seen> = { events: readonly EventName[]; everyMs: number; seen: z.ZodType<Seen>; read(ctx: OpenContext): Promise<Now>; keep(now: Now): Seen; diff(before: Seen, now: Now): Happened[] };
type AnyWatch = { events: readonly EventName[]; everyMs: number; turn(before: unknown, ctx: OpenContext): Promise<{ seen: unknown; happened: Happened[] }> };

const watch = <Now, Seen>({ events, everyMs, seen, read, keep, diff }: Watch<Now, Seen>): AnyWatch => ({
  events,
  everyMs,
  async turn(raw, ctx) {
    const now = await read(ctx);
    const before = raw === undefined ? null : seen.safeParse(raw);
    return { seen: keep(now), happened: before?.success ? diff(before.data, now) : [] };
  },
});

const jobEvent = (name: EventName, job: Job): Happened => ({ name, key: `${job.id}:${job.turn}`, about: `job:${job.id}`, data: { job } });
const JOB_STATES: Partial<Record<Job["state"], EventName>> = { asking: "job.asks", stuck: "job.stuck", done: "job.done", ship: "job.done" };
const arrivalOf = (job: Job) => (job.needs?.kind === "land" ? "job.done" : JOB_STATES[job.state]);

const DueNote = z.object({ file: z.string(), changedAt: z.number(), isDue: z.boolean() });
const isDue = (n: Note, today: string) => n.due !== null && n.due <= today && n.status !== "done" && n.status !== "dropped";

const Pushed = z.object({ name: z.string(), unpushed: z.number(), isIdle: z.boolean() });
const isIdle = (p: Project) => p.changed > 0 && !p.isOpen && (p.lastCommitDays ?? 0) >= IDLE_DAYS;

const todoAbout = (id: string) => (id.startsWith("notes:") ? `note:${id.slice("notes:".length)}` : `todo:${id}`);
const meetingKey = (m: Meeting) => `${m.start}:${m.title}`;

export const WATCHES: Record<string, AnyWatch> = {
  jobs: watch({
    events: ["job.started", "job.asks", "job.stuck", "job.done", "job.closed"],
    everyMs: 2 * SECONDS,
    seen: z.array(Job),
    read: (ctx) => readOpen("jobs", ctx),
    keep: (now) => now,
    diff(before, now) {
      const was = new Map(before.map((j) => [j.id, j]));
      const open = new Set(now.map((j) => j.id));
      return [
        ...now.flatMap((job) => {
          const old = was.get(job.id);
          const arrived = arrivalOf(job);
          const isSame = old !== undefined && old.turn === job.turn && arrivalOf(old) === arrived;
          return [...(old ? [] : [jobEvent("job.started", job)]), ...(arrived && !isSame ? [jobEvent(arrived, job)] : [])];
        }),
        ...before.filter((j) => !open.has(j.id)).map((j) => jobEvent("job.closed", j)),
      ];
    },
  }),
  notes: watch({
    events: ["note.added", "note.changed", "note.due"],
    everyMs: 5 * SECONDS,
    seen: z.array(DueNote),
    read: async (ctx) => ({ notes: await readOpen("notes", ctx), today: localDate(ctx.now.getTime()) }),
    keep: ({ notes, today }) => notes.map((n) => ({ file: n.file, changedAt: n.changedAt, isDue: isDue(n, today) })),
    diff(before, { notes, today }) {
      const was = new Map(before.map((n) => [n.file, n]));
      const event = (name: EventName, note: Note): Happened => ({ name, key: `${note.file}:${name === "note.due" ? note.due : note.changedAt}`, about: `note:${note.file}`, data: { note } });
      return notes.flatMap((note) => {
        const old = was.get(note.file);
        const moved = !old ? [event("note.added", note)] : old.changedAt !== note.changedAt ? [event("note.changed", note)] : [];
        return [...moved, ...(isDue(note, today) && !old?.isDue ? [event("note.due", note)] : [])];
      });
    },
  }),
  todo: watch({
    events: ["todo.added", "todo.cleared"],
    everyMs: 5 * SECONDS,
    seen: z.array(Todo),
    read: (ctx) => readOpen("todo", ctx),
    keep: (now) => now,
    diff(before, now) {
      const only = (list: typeof now, other: typeof now) => list.filter((t) => !other.some((o) => o.id === t.id));
      const event = (name: EventName) => (todo: (typeof now)[number]): Happened => ({ name, key: todo.id, about: todoAbout(todo.id), data: { todo } });
      return [...only(now, before).map(event("todo.added")), ...only(before, now).map(event("todo.cleared"))];
    },
  }),
  meetings: watch({
    events: ["meeting.soon"],
    everyMs: MINUTES,
    seen: z.array(z.string()),
    read: async (ctx) => (await readOpen("meetings", ctx)).filter((m) => !m.isAllDay && m.start > ctx.now.getTime() && m.start - ctx.now.getTime() <= SOON_MS),
    keep: (now) => now.map(meetingKey),
    diff: (before, now) => now.filter((m) => !before.includes(meetingKey(m))).map((meeting) => ({ name: "meeting.soon", key: meetingKey(meeting), about: "meeting", data: { meeting } })),
  }),
  projects: watch({
    events: ["project.pushed", "project.idle"],
    everyMs: 5 * SECONDS,
    seen: z.array(Pushed),
    read: (ctx) => readOpen("projects", ctx),
    keep: (now) => now.map((p) => ({ name: p.name, unpushed: p.unpushed, isIdle: isIdle(p) })),
    diff(before, now) {
      const was = new Map(before.map((p) => [p.name, p]));
      const event = (name: EventName, project: Project): Happened => ({ name, key: project.name, about: `project:${project.name}`, data: { project } });
      return now.flatMap((p) => {
        const old = was.get(p.name);
        if (!old) return [];
        return [...(old.unpushed > 0 && p.unpushed === 0 ? [event("project.pushed", p)] : []), ...(isIdle(p) && !old.isIdle ? [event("project.idle", p)] : [])];
      });
    },
  }),
  lessons: watch({
    events: ["lesson.again", "lesson.held"],
    everyMs: 15 * SECONDS,
    seen: z.array(z.object({ id: z.string(), times: z.number(), isLearned: z.boolean() })),
    read: async (ctx) => (await readOpen("growth", ctx)).lessons,
    keep: (now) => now.map((l) => ({ id: l.id, times: l.saidAt.length, isLearned: l.isLearned })),
    diff(before, now) {
      const was = new Map(before.map((l) => [l.id, l]));
      const event = (name: EventName, lesson: Lesson): Happened => ({ name, key: `${lesson.id}:${lesson.saidAt.length}`, about: `lesson:${lesson.id}`, data: { lesson } });
      return now.flatMap((l) => {
        const old = was.get(l.id);
        if (!old) return [];
        return [...(l.saidAt.length > old.times ? [event("lesson.again", l)] : []), ...(l.isLearned && !old.isLearned ? [event("lesson.held", l)] : [])];
      });
    },
  }),
  collectors: watch({
    events: ["collector.ok", "collector.failed"],
    everyMs: 5 * SECONDS,
    seen: z.record(z.string(), z.number()),
    read: async () => readFragments(collectorNames()).map((f): z.infer<typeof Ran> => ({ name: f.name, title: f.title, status: f.status, why: f.why ?? null, at: Date.parse(f.ranAt) })),
    keep: (now) => Object.fromEntries(now.map((c) => [c.name, c.at])),
    diff: (before, now) => now.filter((c) => c.status !== "off" && c.at > (before[c.name] ?? 0)).map((collector) => ({ name: collector.status === "ok" ? "collector.ok" : "collector.failed", key: `${collector.name}:${collector.at}`, about: `collector:${collector.name}`, data: { collector } })),
  }),
  update: watch({
    events: ["update.ready"],
    everyMs: MINUTES,
    seen: z.string().nullable(),
    read: async (ctx) => (await readOpen("update", ctx)).next,
    keep: (now) => now,
    diff: (before, version) => (version !== null && version !== before ? [{ name: "update.ready", key: version, about: "update", data: { version } }] : []),
  }),
  mods: watch({
    events: ["mod.paused"],
    everyMs: 5 * SECONDS,
    seen: z.array(z.string()),
    read: async (): Promise<PausedMod[]> => [...readPages().paused.filter((p) => !isDraft(p.name)).map(({ name, why }) => ({ kind: "page", name, why })), ...badLooks().map(({ id, why }) => ({ kind: "look", name: id, why }))],
    keep: (now) => now.map((m) => `${m.kind}:${m.name}`),
    diff: (before, now) => now.filter((m) => !before.includes(`${m.kind}:${m.name}`)).map((mod) => ({ name: "mod.paused", key: `${mod.kind}:${mod.name}`, about: `mod:${mod.name}`, data: { mod } })),
  }),
  look: watch({
    events: ["look.changed"],
    everyMs: 5 * SECONDS,
    seen: z.string(),
    read: async () => loadProfile().look,
    keep: (now) => now,
    diff: (before, look) => (look === before ? [] : [{ name: "look.changed", key: look, about: "look", data: { look } }]),
  }),
  day: watch({
    events: ["day.started"],
    everyMs: MINUTES,
    seen: z.string(),
    read: async (ctx) => localDate(ctx.now.getTime()),
    keep: (now) => now,
    diff: (before, date) => (date === before ? [] : [{ name: "day.started", key: date, about: "day", data: { date } }]),
  }),
};
