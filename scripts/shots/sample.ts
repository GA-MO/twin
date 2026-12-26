import { type Lesson, LEARNED_DAYS } from "../../lib/lessons.ts";
import type { Brief, Decided, Engine, GrowthData, Job, JobDetail, LiveData, Me, NoteDetail, NoteKind, NoteRow, NoteStatus, NotesData, PageData, ProfileData, ProjectsData, Sub, Week } from "../../lib/web/types.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type Sample = { me: Me; engine: Engine; pages: PageData; jobs: Record<string, JobDetail>; notes: Record<string, NoteDetail>; decided: Decided[] };

export function sampleAt(now: number): Sample {
  const ago = (ms: number) => now - ms;
  const day = (days: number) => {
    const d = new Date(now + days * DAY);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const sub = (id: string, role: string, title: string, doing: string | null, calls: number): Sub => ({ id, role, title, now: doing ?? "", isRunning: doing !== null, calls, startedAt: ago(20 * MINUTE), activeAt: ago(doing ? 4_000 : 8 * MINUTE) });
  const job = (id: string, project: string, title: string, rest: Partial<Job>): Job => ({ id, project, title, turn: 1, state: "working", now: "", last: null, steps: null, answers: { twin: 0, you: 0, unknown: 0, changed: 0 }, need: null, startedAt: ago(30 * MINUTE), activeAt: ago(5_000), finishedAt: null, isQuiet: false, pace: 8, subs: [], landing: { in: null, next: null }, ...rest });

  const coupon = job("coupon", "checkout-web", "Fix coupon rounding", {
    state: "asking",
    turn: 2,
    landing: { in: null, next: "develop" },
    startedAt: ago(48 * MINUTE),
    activeAt: ago(4 * MINUTE),
    need: { kind: "approve", text: "The total is right with every coupon. All 214 tests pass. Push it to develop?", gates: ["push"] },
  });
  const calendar = job("calendar", "booking-site", "Add a room calendar", {
    now: "Checking the calendar on a phone screen",
    last: { text: "Checking in the browser", at: ago(2 * MINUTE) },
    steps: { title: "Check the calendar on a phone screen", done: 2, of: 5 },
    startedAt: ago(74 * MINUTE),
    landing: { in: null, next: "develop" },
    pace: 14,
    answers: { twin: 2, you: 0, unknown: 0, changed: 0 },
    subs: [
      sub("c1", "reviewer", "Try to book a room twice", "Booking across midnight", 22),
      sub("c2", "explorer", "Find every date format", "Reading the booking form", 13),
      sub("c3", "reviewer", "Read the whole change", null, 31),
    ],
  });
  const login = job("login", "api-gateway", "Update the login library", {
    now: "Checking who can still sign in",
    last: { text: "Running the tests", at: ago(20_000) },
    startedAt: ago(16 * MINUTE),
    landing: { in: null, next: "develop" },
    pace: 9,
    subs: [sub("l1", "explorer", "List what the new version breaks", "Reading the release notes", 17)],
  });
  const invoice = job("invoice", "billing-api", "Send invoices as PDF", { state: "ship", landing: { in: null, next: "develop" }, startedAt: ago(5 * HOUR), finishedAt: ago(2 * HOUR), activeAt: ago(2 * HOUR), pace: 0 });
  const footer = job("footer", "company-site", "Fix the footer links", { state: "done", landing: { in: null, next: "develop" }, startedAt: ago(26 * HOUR), finishedAt: ago(25 * HOUR), activeAt: ago(25 * HOUR), pace: 0 });

  const live: LiveData = {
    seesChats: true,
    chats: [
      { id: "shop", name: "Shop release", isOpen: true, ask: null, jobs: [coupon, login] },
      { id: "booking", name: "Booking site", isOpen: true, ask: null, jobs: [calendar] },
    ],
  };

  const brief: Brief = {
    goal: "A guest picks free nights from a calendar and never sees a room that is already taken.",
    rows: [
      { label: "Look at", lines: ["src/booking/form.tsx", "The calendar in the approved design"] },
      { label: "Leave alone", lines: ["The payment step", "The room list"] },
      { label: "Done when", lines: ["A taken night cannot be picked", "It works on a phone and on a laptop"] },
    ],
    more: "",
    then: [],
  };
  const jobs = Object.fromEntries([coupon, calendar, login, invoice, footer].map((j): [string, JobDetail] => [j.id, { job: j, brief, branch: `nok/${j.id}`, rows: [], plan: null, answers: [] }]));

  const days = (pattern: string) => [...pattern].map(Number);
  const projects: ProjectsData = {
    from: ago(29 * DAY),
    cards: [
      { project: "checkout-web", job: coupon, more: 0, plan: null },
      { project: "billing-api", job: invoice, more: 0, plan: null },
      { project: "booking-site", job: calendar, more: 0, plan: null },
      { project: "api-gateway", job: login, more: 0, plan: null },
    ],
    rows: [
      { project: "checkout-web", days: days("001020010300120010201003012021"), next: { text: "Ask before a coupon is removed", tag: "Next", days: null, note: null } },
      { project: "booking-site", days: days("000001002010030110200112030213"), next: { text: "Send a reminder the day before", tag: "To do", days: 3, note: null } },
      { project: "api-gateway", days: days("000100000200010000100000100011"), next: { text: "Turn off the old login", tag: "Late", days: 2, note: null } },
      { project: "billing-api", days: days("010000100001000020010000100210"), next: null },
      { project: "company-site", days: days("000000100000010000000100000010"), next: { text: "A page for each customer story", tag: "Idea", days: null, note: null } },
    ],
    repos: null,
  };

  const note = (slug: string, title: string, kind: NoteKind, project: string | null, age: number, rest: Partial<NoteRow> = {}): NoteRow => ({ file: `${day(-age)}-${slug}.md`, title, kind, status: "open", project, date: day(-age), due: null, waiting: null, next: null, steps: null, replaced: null, stages: null, changedAt: ago(age * DAY + 2 * HOUR), media: { image: 0, video: 0, audio: 0 }, mediaStamp: "", ...rest });
  const status = (s: NoteStatus) => ({ status: s });
  const refund = note("refund-rule", "Refunds go back to the card, never to store credit", "decision", "checkout-web", 0, status("done"));
  const rows: NoteRow[] = [
    note("old-login", "Turn off the old login", "todo", "api-gateway", 9, { due: day(-2), next: "Move the last two apps", steps: { done: 1, all: 3 } }),
    note("domain", "Renew the domain before it expires", "todo", null, 6, { waiting: { who: "owner", since: day(-1) }, next: "Approve the renewal" }),
    note("reminder", "Send a reminder the day before a stay", "todo", "booking-site", 2, { due: day(3) }),
    refund,
    note("review", "Design review: calendar first, filters later", "meeting", "booking-site", 0, status("done")),
    note("stories", "A page for each customer story", "idea", "company-site", 1, status("thinking")),
    note("totals", "Totals are rounded once, at the end", "fact", "billing-api", 1, status("done")),
    note("gift-cards", "Gift cards that arrive by email", "idea", "checkout-web", 4),
    note("photos", "Photos of the new rooms", "todo", "booking-site", 5, { waiting: { who: "Client", since: day(-4) }, steps: { done: 2, all: 5 } }),
  ];
  const notes: NotesData = { today: day(0), notes: rows, jobs: [], problems: [] };
  const paper = `<p>Two old apps still sign in the old way. After Friday nobody else does.</p><h2>Before turning it off</h2><ul><li>Move the two apps to the new login.</li><li>Tell support which message people will see.</li><li>Keep the old one ready to turn on again for a week.</li></ul><h2>Done when</h2><ul><li>No sign-in has used the old login for 24 hours.</li></ul>`;
  const details = Object.fromEntries(rows.map((n): [string, NoteDetail] => [n.file, { note: n, source: null, parts: null, html: paper, media: [], more: 0, docs: [], mentions: [] }]));

  const week = (back: number, runs: number, right: number, wrong: number): Week => ({ from: day(-7 * back - 6), to: day(-7 * back), runs, right, wrong, more: runs - right - wrong });
  const lesson = (id: string, days: number, mistake: string, short: string, habit: string, times: number, fix: string[] | null = null): Lesson => ({
    id,
    mistake,
    short,
    habit,
    days,
    isLearned: days >= LEARNED_DAYS,
    fix,
    removedAt: null,
    events: Array.from({ length: times }, (_, i) => ({ kind: "said", at: ago((days + (times - 1 - i) * 6) * DAY), project: "booking-site", text: "The gap under the title is off again." })),
  });
  const habits = ["Read every comment on the design", "Fix small things right away", "Look at the page before saying it is done", "Fix it everywhere, not in one place", "Bring choices that are ready to pick", "Close browser tabs when done", "Try a tool before judging it", "Match the other pages", "Ask once, before a long job", "Test the longest name on every button", "Keep the design you approved", "Say what is left, not only what is done"];
  const lessons = [
    lesson("spacing", 3, "Spacing was off from the design", "Spacing is off", "Match the spacing in the design", 3, ["spacing", "spacing-2", "spacing-3"]),
    lesson("branch", 5, "Answered about the wrong branch", "Wrong branch", "Read the branch name first", 2, ["branch", "branch-2"]),
    lesson("extra", 9, "Added a button you did not ask for", "Added extras", "Add only what you asked for", 2),
    lesson("phone", 11, "Fixed on desktop, still broken on phone", "Broken on phone", "Try it on a phone too", 1),
    lesson("long", 12, "Wrote a long answer to a short question", "Long answers", "Keep answers short", 1),
    ...habits.map((habit, i) => lesson(`habit-${i}`, 15 + i * 3, habit, habit, habit, 1)),
  ];
  const growth: GrowthData = {
    soon: null,
    weeks: [week(7, 11, 5, 4), week(6, 14, 7, 4), week(5, 12, 7, 3), week(4, 16, 9, 4), week(3, 15, 10, 3), week(2, 18, 12, 3), week(1, 17, 12, 3), week(0, 19, 16, 1)],
    word: "better",
    rounds: [
      { date: day(-38), what: ["Opens the page before saying a screen is done"], word: "better", before: 45, after: 58 },
      { date: day(-19), what: ["Asks once, before a long job starts"], word: "better", before: 58, after: 67 },
      { date: day(-4), what: ["Tests the longest text on every button"], word: "early", daysLeft: 3 },
    ],
    weakest: [
      { kind: "ui-redo", runs: 9, right: 4 },
      { kind: "ci", runs: 7, right: 5 },
      { kind: "feature", runs: 21, right: 17 },
    ],
    did: [
      { action: "close", count: 14 },
      { action: "approve", count: 9 },
      { action: "answer", count: 11 },
      { action: "dispatch", count: 6 },
    ],
    trust: { made: 126, changed: 5 },
    changed: 1,
    asked: [ago(3 * DAY), ago(DAY), ago(DAY / 2)],
    again: { week: 2, before: 5 },
    fixes: [
      { keys: ["spacing", "spacing-2", "spacing-3"], lesson: "spacing", title: "Compare the spacing with the design before it reports", change: "Every screen is laid over the design at each width before you see it.", check: "" },
      { keys: ["branch", "branch-2"], lesson: "branch", title: "Read the branch name before it answers a question about it", change: "It reads the branch name before it answers.", check: "" },
    ],
    teach: [
      { file: `${day(-2)}-feedback-dates.md`, title: "Write dates with the month's name", words: "03/04 can be read two ways" },
      { file: `${day(-5)}-feedback-tables.md`, title: "Keep tables under five columns", words: "I cannot read this on my phone" },
    ],
    lessons,
  };

  const known = (topic: string, sure: number) => ({ topic, sure });
  const profile: ProfileData = {
    since: day(-64),
    saved: { notes: { state: "saved", at: ago(22 * MINUTE) }, code: { state: "same", at: ago(3 * HOUR) } },
    known: [known("How you decide", 3), known("Design taste", 3), known("How you review", 3), known("Code style", 3), known("Your projects", 3), known("Your tools", 2), known("Your week", 2), known("Your team", 1), known("Life outside work", 0)],
    connections: [
      { id: "chrome", name: "Chrome", what: "Opens and tests web pages", lastUsed: ago(6 * MINUTE), state: "on" },
      { id: "github", name: "GitHub", what: "Code and pull requests", lastUsed: ago(40 * MINUTE), state: "on" },
      { id: "figma", name: "Figma", what: "Designs", lastUsed: ago(DAY), state: "on" },
      { id: "calendar", name: "Google Calendar", what: "Meetings", lastUsed: ago(2 * HOUR), state: "on" },
      { id: "collector-radar", name: "Radar", what: "News for you", lastUsed: null, state: "off", collector: "radar", blocked: null },
    ],
    skills: [
      { name: "dispatch", title: "Dispatch", trigger: "fix X in Y", uses: 84, isOwn: false, failed: null },
      { name: "release-notes", title: "Release notes", trigger: "what changed this week", uses: 17, isOwn: true, failed: null },
      { name: "design-review", title: "Design review", trigger: "check this screen", uses: 12, isOwn: true, failed: null },
      { name: "improve", title: "Improve", trigger: "that is not how I do it", uses: 9, isOwn: false, failed: null },
      { name: "invoice", title: "Invoice", trigger: "bill this client", uses: 6, isOwn: true, failed: null },
      { name: "standup", title: "Standup", trigger: "what did I do yesterday", uses: 5, isOwn: true, failed: null },
    ],
    may: [
      { title: "Does it quietly", items: [{ text: "Push its own branch", when: [], tag: null }, { text: "Clear old build files", when: [], tag: null }] },
      { title: "Does it, then tells you", items: [{ text: "Answer a worker", when: [], tag: null }, { text: "Send work to a project", when: [], tag: null }] },
      { title: "Asks you first", items: [{ text: "Push to develop", when: [], tag: null }, { text: "Anything that costs money", when: [], tag: null }] },
      { title: "Never", items: [{ text: "Release to production", when: [], tag: null }, { text: "Write a password to a file", when: [], tag: null }] },
    ],
    problems: [],
    usage: "ready",
  };

  return {
    me: { name: "nok", version: "", folder: "/my-twin", canAct: true, build: "sample", look: "glass", looks: [], mods: { at: "", tabs: [], asks: [], buttons: [] } },
    engine: { version: "0.4.0", changes: [], next: null, check: { at: ago(12 * MINUTE), failed: false } },
    pages: { live, projects, notes, growth, profile },
    jobs,
    notes: details,
    decided: [],
  };
}
