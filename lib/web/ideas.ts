import type { Lang } from "../lang.ts";
import type { OpenContext } from "../open/define.ts";
import { type OpenData, readOpen } from "../open/index.ts";
import type { Idea } from "./types.ts";

const DAY_MS = 86_400_000;
const SHOWN = 3;
const AHEAD_DAYS = 90;
const TITLE_MAX = 60;

const SOURCES = ["projects", "notes", "meetings", "packages"] as const;
type Source = (typeof SOURCES)[number];
export type Seen = { [S in Source]: OpenData<S> };
type Candidate = Idea & { from: Source };

const short = (title: string) => (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1).trimEnd()}…` : title);
const noonOf = (day: string) => Date.parse(`${day}T12:00`);

function candidates({ projects, notes, meetings, packages }: Seen, now: number, lang: Lang): Candidate[] {
  const say = (th: string, en: string) => (lang === "th" ? th : en);
  const andMore = ([first = "", ...rest]: string[]) => (rest.length ? say(`${first} และอีก ${rest.length}`, `${first} and ${rest.length} more`) : first);
  const inDays = (n: number) => (n === 0 ? say("วันนี้", "today") : n === 1 ? say("พรุ่งนี้", "tomorrow") : say(`อีก ${n} วัน`, `in ${n} days`));
  const waited = (n: number) => (n > 0 ? say(`รอมา ${n} วัน`, `for ${n} ${n === 1 ? "day" : "days"}`) : say("ตั้งแต่วันนี้", "since today"));
  const today = new Date(now).setHours(12, 0, 0, 0);
  const daysTo = (day: string) => Math.round((noonOf(day) - today) / DAY_MS);
  const open = notes.filter((n) => n.status !== "done" && n.status !== "dropped");
  const ahead = projects.filter((p) => p.unpushed > 0).toSorted((a, b) => b.unpushed - a.unpushed);
  const commits = ahead.reduce((sum, p) => sum + p.unpushed, 0);
  const waiting = open.flatMap((n) => (n.waiting && n.waiting.who !== "owner" ? [n.waiting] : [])).toSorted((a, b) => a.since.localeCompare(b.since))[0];
  const dated = open.flatMap((n) => (n.due ? [{ title: n.title, days: daysTo(n.due) }] : [])).toSorted((a, b) => a.days - b.days);
  const late = dated.filter((n) => n.days < 0), next = dated.find((n) => n.days >= 0 && n.days <= AHEAD_DAYS);
  const unsafe = packages.filter((p) => p.advisories.length).map((p) => p.project);
  const started = open.flatMap((n) => {
    const steps = n.steps.filter((s) => s.state !== "cut"), done = steps.filter((s) => s.state === "done").length;
    return done && done < steps.length ? [{ title: n.title, done, of: steps.length }] : [];
  })[0];
  const meeting = meetings.find((m) => !m.isAllDay);
  const all: (Candidate | false | undefined)[] = [
    commits > 0 && { from: "projects", text: say(`commit ${commits} อันที่อยู่แค่ในเครื่องนี้`, commits === 1 ? "The commit that is only on this computer" : `The ${commits} commits that are only on this computer`), detail: andMore(ahead.map((p) => p.name)) },
    waiting && { from: "notes", text: say(`เรื่องที่ฉันยังรอจาก ${short(waiting.who)}`, `What I still wait for from ${short(waiting.who)}`), detail: waited(-daysTo(waiting.since)) },
    late[0] && { from: "notes", text: say(`งาน ${late.length} อย่างที่เลยกำหนดแล้ว`, late.length === 1 ? "The one thing that is past its day" : `The ${late.length} things that are past their day`), detail: andMore(late.map((n) => short(n.title))) },
    next && { from: "notes", text: say(`อีกกี่วันถึง: ${short(next.title)}`, `Days left until: ${short(next.title)}`), detail: inDays(next.days) },
    unsafe.length > 0 && { from: "packages", text: say("โปรเจกต์ไหนของฉันต้องอัปเดตเรื่องความปลอดภัย", "Which of my projects need a security update"), detail: andMore(unsafe) },
    meeting && { from: "meetings", text: say("ประชุมครั้งต่อไปของฉัน และอีกนานไหมกว่าจะเริ่ม", "My next meetings, and how long until the first"), detail: short(meeting.title) },
    started && { from: "notes", text: say(`ทำไปถึงไหนแล้ว: ${short(started.title)}`, `How far I am with: ${short(started.title)}`), detail: say(`${started.done} จาก ${started.of} ขั้น`, `${started.done} of ${started.of} steps`) },
  ];
  return all.filter((c) => typeof c === "object");
}

export function ideasFrom(seen: Seen, shown: ReadonlySet<string>, now: number, lang: Lang): Idea[] {
  const all = candidates(seen, now, lang);
  const firstOfEach = all.filter((c, i) => all.findIndex((other) => other.from === c.from) === i);
  const rest = all.filter((c) => !firstOfEach.includes(c));
  const isNew = (c: Candidate) => !shown.has(c.from);
  return [...firstOfEach.filter(isNew), ...rest.filter(isNew), ...all.filter((c) => !isNew(c))].slice(0, SHOWN).map(({ text, detail }) => ({ text, detail }));
}

export async function ideasNow(ctx: OpenContext, shown: ReadonlySet<string>, lang: Lang): Promise<Idea[]> {
  const [projects, notes, meetings, packages] = await Promise.all([readOpen("projects", ctx), readOpen("notes", ctx), readOpen("meetings", ctx), readOpen("packages", ctx)]);
  return ideasFrom({ projects, notes, meetings, packages }, shown, ctx.now.getTime(), lang);
}
