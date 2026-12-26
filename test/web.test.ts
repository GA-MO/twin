import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { CLOCK_SLACK_MS } from "../lib/decisions.ts";
import { isWebNews, webNewsText } from "../lib/webnews.ts";
import { faceOf, LOOKS } from "../lib/looks.ts";
import type { Decided, AnswerBody, FeedMessage, Job, JobDetail, LiveData, Page } from "../lib/web/types.ts";
import { freePort, webFixture, type WebFixture, type WebServer } from "./web-fixture.ts";
import { isWindows, SLOW, stub, systemPath } from "./system.ts";

let s: WebFixture;
let web: WebServer;
let project = "";

beforeAll(async () => {
  s = webFixture();
  project = s.project("harbor");
  s.chats([{ id: "chat-one", name: "Fix the harbor app" }]);
  web = await s.serve();
}, 60_000 * SLOW);

afterAll(async () => {
  await web.stop();
  s.remove();
});

function watch<P extends Page>(page: P) {
  const stop = new AbortController();
  const seen: FeedMessage<P>[] = [];
  const reading = fetch(`${web.url}/api/feed/${page}`, { signal: stop.signal }).then(async (r) => {
    let text = "";
    for await (const chunk of r.body!.pipeThrough(new TextDecoderStream())) {
      text += chunk;
      for (let cut = text.indexOf("\n\n"); cut >= 0; cut = text.indexOf("\n\n")) {
        if (text.startsWith("data: ")) seen.push(JSON.parse(text.slice(6, cut)));
        text = text.slice(cut + 2);
      }
    }
  });
  const done = reading.catch(() => {});
  return {
    async until(is: (message: FeedMessage<P>) => boolean, ms = 15_000 * SLOW): Promise<FeedMessage<P>> {
      for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(40)) {
        const last = seen.at(-1);
        if (last && is(last)) return last;
      }
      throw new Error(`the page never showed it. Last: ${JSON.stringify(seen.at(-1))}`);
    },
    close: () => (stop.abort(), done),
  };
}

const jobIn = (message: FeedMessage<"live">, id: string): Job | undefined => (message.ok ? message.data.chats.flatMap((c) => c.jobs).find((j) => j.id === id) : undefined);

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(web.url + path, { method: "POST", body: JSON.stringify(body), headers: { origin: web.url, "content-type": "application/json", "x-twin-act": "1", ...headers } });
const answer = async (body: AnswerBody) => (await post("/api/answer", body)).json();

test("a job starts, asks, is answered from the page and finishes, and the open page follows without a reload", async () => {
  const live = watch("live");
  const first = await live.until((m) => m.ok);
  expect(first).toEqual({ ok: true, data: { chats: [], seesChats: true } satisfies LiveData });

  const id = s.dispatch(project, "save-button", s.brief("The save button works"), "chat-one");
  s.say(id, "Reading the form", [{ id: "agent-a", title: "Check the tests", isRunning: true, calls: 3, type: "pstack:thermo-nuclear-review-subagent", now: "Read the changed form" }]);
  const started = await live.until((m) => (jobIn(m, id)?.subs.length ?? 0) > 0);
  expect(started.ok && started.data.chats.map((c) => [c.name, c.isOpen])).toEqual([["Fix the harbor app", true]]);
  expect(jobIn(started, id)).toMatchObject({ project: "harbor", title: "The save button works", state: "working", now: "Reading the form", need: null, subs: [{ role: "Reviewer", title: "Check the tests", now: "Read the changed form", isRunning: true, calls: 3 }] });

  s.finish("save-button", { outcome: "needs-input", question: "Save on blur or on click?", answers: ["On click", "On blur"] });
  const reviewing = await live.until((m) => jobIn(m, id)?.now.includes("reviewing") === true);
  expect(jobIn(reviewing, id)).toMatchObject({ state: "working", need: null, finishedAt: null });
  await s.reviewed(id);
  const asked = await live.until((m) => jobIn(m, id)?.state === "asking");
  expect(jobIn(asked, id)?.need).toEqual({ kind: "question", text: "Save on blur or on click?", list: [], answers: ["On click", "On blur"] });

  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: "On click, please" } })).toEqual({ ok: true });
  await live.until((m) => jobIn(m, id)?.state === "working");
  await Bun.sleep(400);
  expect(s.prompts("save-button")).toContain("On click, please");

  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: "Again" } })).toMatchObject({ ok: false, moved: true });

  s.finish("save-button", { did: "The button saves", commits: 2 });
  await s.reviewed(id);
  const done = await live.until((m) => jobIn(m, id)?.state !== "working");
  expect(jobIn(done, id)).toMatchObject({ turn: 2, landing: { in: null, next: "main" }, need: null });
  expect(["ship", "done"]).toContain(jobIn(done, id)!.state);
  expect(s.prompts("save-button")).not.toContain("Again");
  const detail = await (await fetch(`${web.url}/api/job/${id}`)).json();
  expect(detail.rows).toContainEqual({ label: "Done", lines: ["The button saves"] });
  expect(detail.brief).toMatchObject({ goal: "The save button works ทุกครั้ง", more: "", then: [{ gates: [], said: { text: "On click, please", list: [] } }] });
  expect(detail.brief.rows).toContainEqual({ label: "Must not", lines: ["เพิ่ม dependency"] });
  await live.close();
}, 60_000 * SLOW);

test("a working job shows what it did last and the step it is on, and drops words it said long before that", async () => {
  const live = watch("live");
  const id = s.dispatch(project, "fresh-card", s.brief("The card stays fresh"), "chat-one");
  s.worked(id, { startedMinutesAgo: 60, rows: [{ minutesAgo: 50, says: "Reading the form first" }, { minutesAgo: 2, runs: "bun test" }] });
  const moved = jobIn(await live.until((m) => jobIn(m, id)?.last != null), id);
  expect(moved).toMatchObject({ state: "working", now: "", last: { text: "Running the tests" }, steps: null });
  expect(Date.now() - (moved?.last?.at ?? 0)).toBeGreaterThan(110_000);

  s.worked(id, { startedMinutesAgo: 60, rows: [{ minutesAgo: 3, says: "Now the save button" }, { minutesAgo: 1, runs: "bun test" }] });
  s.steps(id, [
    { subject: "1. `how` over the affected subsystem.", status: "completed" },
    { subject: "Move the form", status: "completed" },
    { subject: "Save on click", status: "in_progress" },
    { subject: "Check at three widths", status: "pending" },
    { subject: "deslop", status: "pending" },
  ]);
  const onStep = await live.until((m) => jobIn(m, id)?.steps != null && jobIn(m, id)?.now !== "");
  expect(jobIn(onStep, id)).toMatchObject({ now: "Now the save button", steps: { title: "Save on click", done: 1, of: 3 } });

  s.finish("fresh-card", { outcome: "needs-input", question: "Save on blur too?" });
  await s.reviewed(id);
  const asked = await live.until((m) => jobIn(m, id)?.state === "asking");
  expect(jobIn(asked, id)).toMatchObject({ last: null, steps: null });

  s.steps(id, ["Move the form", "Save on click", "Check at three widths"].map((subject) => ({ subject, status: "completed" })), 20);
  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: "Yes" } })).toEqual({ ok: true });
  await live.until((m) => jobIn(m, id)?.turn === 2 && jobIn(m, id)?.state === "working");
  s.worked(id, { startedMinutesAgo: 1, rows: [{ minutesAgo: 4, says: "All saved" }, { minutesAgo: 3, runs: "bun test" }, { minutesAgo: 0.5, says: "No response requested." }] });
  const resumed = await live.until((m) => jobIn(m, id)?.now === "");
  expect(jobIn(resumed, id)).toMatchObject({ turn: 2, last: null, steps: null });
  s.finish("fresh-card", { did: "Done" });
  await s.reviewed(id);
  await live.close();
}, 60_000 * SLOW);

test("a job counts the answers the twin gave it by itself apart from the owner's, and shows both sides of each", async () => {
  const live = watch("live");
  expect(s.twin(["consent", "claudeCode", "on"]).code).toBe(0);
  const id = s.dispatch(project, "who-answered", s.brief("The form asks first"), "chat-one");
  const send = (cause: string, shell: string, ...args: string[]) => {
    s.chatRow("chat-one", { type: "user", message: { content: cause } });
    s.chatRow("chat-one", { type: "assistant", message: { content: [{ type: "tool_use", id: `t-${args.join()}`, name: "Bash", input: { command: shell } }] } });
    expect(s.twin(["followup", id, ...args], "On click", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  };
  const asks = async (question: string) => {
    s.finish("who-answered", { outcome: "needs-input", question });
    await s.reviewed(id);
  };
  const count = async (turn: number) => jobIn(await live.until((m) => jobIn(m, id)?.turn === turn), id)?.answers;

  await asks("On blur or on click?");
  expect(await count(1)).toEqual({ twin: 0, you: 0, unknown: 0, changed: 0 });
  send("<task-notification>done</task-notification>", `R=${id}; bun twin.ts followup $R "On click"`);
  expect(await count(2)).toEqual({ twin: 1, you: 0, unknown: 0, changed: 0 });

  await asks("Which label?");
  send("ไม่ใช่ ใช้ป้ายเดิม", `bun twin.ts followup ${id} "Keep the label"`, "--fix");
  expect(await count(3)).toEqual({ twin: 1, you: 1, unknown: 0, changed: 1 });

  await asks("Push it?");
  expect(await answer({ run: id, turn: 3, reply: { kind: "text", text: "Not yet" } })).toEqual({ ok: true });
  expect(await count(4)).toEqual({ twin: 1, you: 2, unknown: 0, changed: 1 });

  await asks("Which colour?");
  expect(s.twin(["followup", id], "Blue", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  expect(await count(5)).toEqual({ twin: 1, you: 2, unknown: 1, changed: 1 });

  await asks("Which size?");
  await Bun.sleep(CLOCK_SLACK_MS + 100);
  s.chatRow("chat-one", { type: "user", message: { content: "<task-notification>done</task-notification>" } });
  s.chatRow("chat-one", { type: "assistant", message: { content: [{ type: "tool_use", id: "asked-owner", name: "AskUserQuestion", input: {} }] } });
  s.chatRow("chat-one", { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "asked-owner", content: "Small" }] } });
  s.chatRow("chat-one", { type: "assistant", message: { content: [{ type: "tool_use", id: "t-size", name: "Bash", input: { command: `bun twin.ts followup ${id} "Small"` } }] } });
  expect(s.twin(["followup", id], "Small", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  expect(await count(6)).toEqual({ twin: 1, you: 3, unknown: 1, changed: 1 });

  const { answers }: JobDetail = await (await fetch(`${web.url}/api/job/${id}`)).json();
  expect(answers).toMatchObject([
    { turn: 2, by: "twin", asked: { text: "On blur or on click?" }, said: { text: "On click" }, changed: { said: "ไม่ใช่ ใช้ป้ายเดิม" } },
    { turn: 3, by: "you", asked: { text: "Which label?" }, changed: null },
    { turn: 4, by: "you", asked: { text: "Push it?" }, said: { text: "Not yet" } },
    { turn: 5, by: null, said: { text: "Blue" } },
    { turn: 6, by: "you", asked: { text: "Which size?" } },
  ]);
  s.finish("who-answered", { did: "Done" });
  await s.reviewed(id);
  expect(s.twin(["consent", "claudeCode", "off"]).code).toBe(0);
  const unread = await live.until((m) => jobIn(m, id)?.answers.unknown === 4);
  expect(jobIn(unread, id)?.answers).toEqual({ twin: 0, you: 1, unknown: 4, changed: 0 });
  await live.close();
}, 90_000 * SLOW);

test("a job that ended with nobody to handle it, or with nothing to say, tells the owner what happened", async () => {
  const live = watch("live");
  const hasSignals = !isWindows, silent = /finished without a report/;
  const ends = [
    { slug: "stopped-early", chat: "chat-one", report: { stop: true }, state: hasSignals ? "paused" : "stuck", says: hasSignals ? /Stopped before it finished/ : silent },
    { slug: "stopped-alone", chat: "gone-chat", report: { stop: true }, state: "stuck", says: hasSignals ? /Stopped before it finished/ : silent },
    { slug: "killed-early", chat: "chat-one", report: { kill: true }, state: "stuck", says: hasSignals ? /The computer ended it/ : silent },
    { slug: "failed-silent", chat: "chat-one", report: { crash: true }, state: "stuck", says: silent },
    { slug: "done-alone", chat: "gone-chat", report: { commits: 1 }, state: "asking", says: /Finished, not in main yet\. No open chat/ },
  ];
  for (const { slug, chat, report, state, says } of ends) {
    const run = s.dispatch(project, slug, s.brief("Save the draft"), chat);
    s.finish(slug, report);
    await s.reviewed(run);
    const job = jobIn(await live.until((m) => jobIn(m, run)?.state === state), run)!;
    expect(job.need?.text).toMatch(says);
  }
  await live.close();
}, 60_000 * SLOW);

test("answering from the page leaves the run with the chat that sent it", async () => {
  const live = watch("live");
  const id = s.dispatch(project, "owner-stays", s.brief("Owner stays"), "chat-one");
  s.finish("owner-stays", { outcome: "needs-approval", question: "Push it?", gates_requested: ["push"] });
  await s.reviewed(id);
  await live.until((m) => jobIn(m, id)?.need?.kind === "approve");
  expect(await answer({ run: id, turn: 1, reply: { kind: "approve" } })).toEqual({ ok: true });
  const after = await live.until((m) => jobIn(m, id)?.state === "working");
  expect(after.ok && after.data.chats.find((c) => c.jobs.some((j) => j.id === id))?.id).toBe("chat-one");
  expect(news(id)).toMatch(/answered run \S+ on the web page: "[^"]+ push"/);
  s.finish("owner-stays", {});
  await s.reviewed(id);
  await live.close();
}, 60_000 * SLOW);

const news = (id: string): string | null => JSON.parse(s.twin(["runs", "--json"], "", { TWIN_LANG: "en" }).out).runs.find((r: { id: string }) => r.id === id).news;

test("the chat that sent a job hears what was answered on the page until it is marked as told, and never about its own answers", async () => {
  const id = s.dispatch(project, "hear-me", s.brief("Hear me"), "chat-one");
  s.finish("hear-me", { outcome: "needs-input", question: "Ship it?" });
  await s.reviewed(id);
  expect(news(id)).toBeNull();
  expect(s.twin(["told", id, "1"]).code).toBe(1);
  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: `Yes ${"x".repeat(5000)}` } })).toEqual({ ok: true });
  expect(news(id)).toContain('"Yes xxx');
  expect(news(id)!.length).toBeLessThan(1200);
  s.finish("hear-me", { outcome: "needs-input", question: "And now?" });
  await s.reviewed(id);
  expect(news(id)).toContain("as turn 2");
  for (const bad of [["told"], ["told", id], ["told", id, "0"], ["told", id, "x"], ["told", "nope", "2"]]) expect(s.twin(bad).code).toBe(1);
  expect(s.twin(["told", id, "2"]).code).toBe(0);
  expect(news(id)).toBeNull();
  expect(s.twin(["followup", id], "from the chat", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  expect(news(id)).toBeNull();
  s.finish("hear-me", {});
  await s.reviewed(id);
}, 60_000 * SLOW);

test("the chat still hears an answer after the worker was sent back to check its own work, and a damaged answer hides no other job", async () => {
  const id = s.dispatch(project, "sent-back", s.brief("Sent back"), "chat-one");
  s.finish("sent-back", { outcome: "needs-input", question: "Ship it?" });
  await s.reviewed(id);
  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: "ลุยเลย" } })).toEqual({ ok: true });
  s.finish("sent-back", { ledger: [] });
  const run = join(s.repo, "runs", id);
  for (const end = Date.now() + 10_000; !existsSync(join(run, "turn-3", "pid")) && Date.now() < end; ) await Bun.sleep(50);
  expect(existsSync(join(run, "turn-3", "check"))).toBe(true);
  expect(news(id)).toContain("as turn 2");
  const kept = readFileSync(join(run, "turn-2", "web.json"), "utf8");
  writeFileSync(join(run, "turn-2", "web.json"), "");
  expect(news(id)).toBeNull();
  writeFileSync(join(run, "turn-2", "web.json"), kept);
  expect(s.twin(["told", id, "3"]).code).toBe(0);
  expect(news(id)).toBeNull();
  s.finish("sent-back", {});
  await s.reviewed(id);
}, 60_000 * SLOW);

test("what the band says about a web answer is never taken for the owner's own words", () => {
  const before = process.env["TWIN_LANG"];
  for (const lang of ["th", "en"]) {
    process.env["TWIN_LANG"] = lang;
    const text = webNewsText("1222-1407-harbor-x", 2, "ลุยเลย");
    expect(isWebNews(text)).toBe(true);
    expect(isWebNews(`The twin plugin sent a message: ${text.replace(/\s+/g, " ")}`)).toBe(true);
  }
  if (before === undefined) delete process.env["TWIN_LANG"];
  else process.env["TWIN_LANG"] = before;
  expect(isWebNews("ลุยเลย")).toBe(false);
  expect(isWebNews("The twin plugin sent a message: ok push 1222-1407-harbor-x")).toBe(false);
});

test("an answer never lands on a later question when the chat answers the same job first", async () => {
  const id = s.dispatch(project, "two-answers", s.brief("Two answers"), "chat-one");
  s.finish("two-answers", { outcome: "needs-input", question: "First question?" });
  await s.reviewed(id);
  const claimedByChat = join(s.repo, "runs", id, "turn-2");
  mkdirSync(claimedByChat);
  expect(await answer({ run: id, turn: 1, reply: { kind: "text", text: "FROM THE PAGE" } })).toMatchObject({ ok: false, moved: true });
  rmSync(claimedByChat, { recursive: true });
  expect(s.twin(["followup", id], "FROM THE CHAT", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  s.finish("two-answers", { outcome: "needs-input", question: "Second question?" });
  await s.reviewed(id);
  await Bun.sleep(500);
  expect(s.prompts("two-answers")).toContain("FROM THE CHAT");
  expect(s.prompts("two-answers")).not.toContain("FROM THE PAGE");
  expect(await answer({ run: id, turn: 2, reply: { kind: "text", text: "To the second" } })).toEqual({ ok: true });
  s.finish("two-answers", {});
  await s.reviewed(id);
}, 60_000 * SLOW);

test("an answer sent just before the page's server stops still reaches the worker", async () => {
  const own = await s.serve();
  const id = s.dispatch(project, "last-word", s.brief("Last word"), "chat-one");
  s.finish("last-word", { outcome: "needs-approval", question: "Carry on?", gates_requested: [] });
  await s.reviewed(id);
  expect((await (await fetch(`${own.url}/api/job/${id}`)).json()).job.need).toMatchObject({ kind: "question", text: "Carry on?" });
  const sending = fetch(`${own.url}/api/answer`, { method: "POST", body: JSON.stringify({ run: id, turn: 1, reply: { kind: "text", text: "KEEP ME" } }), headers: { origin: own.url, "content-type": "application/json", "x-twin-act": "1" } }).catch(() => null);
  await Bun.sleep(120);
  expect(await own.stop()).toBe(0);
  await sending;
  await Bun.sleep(400);
  expect(s.prompts("last-word")).toContain("KEEP ME");
  s.finish("last-word", {});
  await s.reviewed(id);
}, 60_000 * SLOW);

test("a design whose name holds a plus sign can be picked, and a refused pick leaves the job free to answer", async () => {
  const id = s.dispatch(project, "pick-one", s.brief("Pick one"), "chat-one");
  const file = join(s.repo, "runs", id, "run.json");
  const image = join(s.work, "still.png");
  writeFileSync(image, "x");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), locks: [{ id: "l1", part: "Header", approved: [], waived: false }] }));
  s.finish("pick-one", { outcome: "needs-input", question: "Pick", locks: [{ lock: "l1", options: [{ name: "Tabs + list", file: image, why: "w" }, { name: "B", file: image, why: "w" }] }] });
  await s.reviewed(id);
  expect(await answer({ run: id, turn: 1, reply: { kind: "pick", picks: { l1: "Nope" }, text: "" } })).toMatchObject({ ok: false, moved: false });
  expect(await answer({ run: id, turn: 1, reply: { kind: "pick", picks: { l1: "Tabs + list" }, text: "" } })).toEqual({ ok: true });
  s.finish("pick-one", {});
  await s.reviewed(id);
}, 60_000 * SLOW);

test("a closed chat's title is read only after the owner agreed to share past chats", async () => {
  mkdirSync(join(s.home, ".claude/projects/fixture"), { recursive: true });
  writeFileSync(join(s.home, ".claude/projects/fixture/closed-chat.jsonl"), `${JSON.stringify({ type: "custom-title", customTitle: "Private title" })}\n`);
  const id = s.dispatch(project, "quiet-chat", s.brief("Quiet chat"), "closed-chat");
  const live = watch("live");
  const seen = await live.until((m) => jobIn(m, id) !== undefined);
  expect(seen.ok && seen.data.chats.find((c) => c.jobs.some((j) => j.id === id))?.name).toBe("Closed chat");
  s.finish("quiet-chat", {});
  await s.reviewed(id);
  await live.close();
}, 60_000 * SLOW);

test("a question in an open chat shows on the page until it is answered there, and only after the owner agreed to share chats", async () => {
  const scope = (to: string) => expect(s.twin(["setup", "nova", "--scope", to, "--no-schedule", "--no-doctor"]).code).toBe(0);
  scope("project");
  const run = s.dispatch(project, "asks-nothing", s.brief("Ask nothing"), "chat-one");
  const worker = s.sessionOf(run);
  const asks = (m: FeedMessage<"live">) => (m.ok ? m.data.chats.flatMap((c) => (c.ask ? [{ name: c.name, text: c.ask.text, jobs: c.jobs.length }] : [])) : []);
  s.chats([
    { id: "chat-one", name: "Fix the harbor app" },
    { id: "chat-two", name: "Plan the week" },
    { id: worker, name: "A worker" },
    { id: "chat-far", name: "Another folder", cwd: "/somewhere/else" },
  ]);
  for (const id of ["chat-two", worker, "chat-far"]) {
    s.chatRow(id, { type: "user", message: { content: "Plan my week" } });
    s.chatRow(id, { type: "assistant", message: { content: [{ type: "tool_use", id: "w1", name: "mcp__ccd_turn__wrap_up", input: { ask: "Start on Monday?" } }] } });
  }
  const live = watch("live");
  await live.until((m) => m.ok);
  await Bun.sleep(10_000);
  expect(asks(await live.until((m) => m.ok))).toEqual([]);
  s.twin(["consent", "claudeCode", "on"]);
  expect(asks(await live.until((m) => asks(m).length > 0))).toEqual([{ name: "Plan the week", text: "Start on Monday?", jobs: 0 }]);
  s.hideChats();
  await Bun.sleep(10_000);
  expect(asks(await live.until((m) => m.ok))).toHaveLength(1);
  s.chatRow("chat-two", { type: "user", message: { content: "Yes" } });
  await live.until((m) => m.ok && !asks(m).length);
  s.twin(["consent", "claudeCode", "off"]);
  s.chats([{ id: "chat-one", name: "Fix the harbor app" }]);
  scope("global");
  s.finish("asks-nothing", {});
  await s.reviewed(run);
  await live.close();
}, 60_000 * SLOW);

test("a request another website could send is refused and changes nothing", async () => {
  const body = { run: "x", turn: 1, reply: { kind: "text", text: "hi" } };
  const status = async (headers: Record<string, string>) => (await post("/api/answer", body, headers)).status;
  expect(await status({ origin: "https://evil.example" })).toBe(403);
  expect(await status({ origin: "null" })).toBe(403);
  expect(await status({ "x-twin-act": "" })).toBe(403);
  expect(await status({ "content-type": "text/plain" })).toBe(415);
  expect(await status({ "sec-fetch-site": "cross-site" })).toBe(403);
  expect(await status({ "sec-fetch-site": "same-site" })).toBe(403);
  expect(await status({ host: "evil.example" })).toBe(403);
  expect((await fetch(`${web.url}/api/me`, { headers: { host: `rebind.example:${new URL(web.url).port}` } })).status).toBe(403);
  expect((await fetch(`${web.url}/api/me`, { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
  expect((await fetch(`${web.url}/api/me`, { method: "PUT", headers: { origin: web.url } })).status).toBe(405);
  expect(await status({})).toBe(409);
});

test("a body the page would never send is refused", async () => {
  const bad: unknown[] = [null, {}, { run: "../../etc", turn: 1, reply: { kind: "text", text: "a" } }, { run: "a", turn: 0, reply: { kind: "text", text: "a" } }, { run: "a", turn: 1.5, reply: { kind: "text", text: "a" } }, { run: "a", turn: 1, reply: { kind: "text", text: "  " } }, { run: "a", turn: 1, reply: { kind: "text", text: "a".repeat(20_001) } }, { run: "a", turn: 1, reply: { kind: "other" } }];
  for (const b of bad) expect((await post("/api/answer", b)).status).toBe(400);
  expect((await post("/api/collector", { name: "../x", act: "on" })).status).toBe(400);
  expect((await fetch(`${web.url}/api/job/%E0%A4%A`)).status).toBe(404);
  expect((await fetch(`${web.url}/api/job/nope`)).status).toBe(404);
  expect((await fetch(`${web.url}/../twin.ts`)).status).toBe(404);
  const typed = await fetch(`${web.url}/guess`, { redirect: "manual", headers: { "sec-fetch-dest": "document" } });
  expect([typed.status, typed.headers.get("location")]).toEqual([302, "/"]);
});

test("notes are listed, searched in full and read, and no path reaches a file that is not a note", async () => {
  s.write("notes/2026-01-02-tea.md", "---\nkind: idea\nproject: harbor\n---\n# Tea house\n\nSells **jasmine** tea near the pier\n\n<script>alert(1)</script>");
  s.write("notes/2026-01-03-paint.md", "---\nkind: todo\ndue: 2026-01-09\n---\n# ทาสีประตู\n\nสีฟ้า");
  s.write("notes/2026-01-04-broken.md", "---\nkind: nonsense\n---\n# Broken");
  s.write("secret.md", "# not a note");
  const get = async (path: string) => (await fetch(web.url + path)).json();
  const notes = watch("notes");
  const listed = await notes.until((m) => m.ok && m.data.notes.length === 2);
  expect(listed.ok && listed.data.notes.map((n) => [n.title, n.kind, n.due])).toEqual([["ทาสีประตู", "todo", "2026-01-09"], ["Tea house", "idea", null]]);
  expect(listed.ok && listed.data.problems.map((p) => p.file)).toEqual(["2026-01-04-broken.md"]);
  await notes.close();
  expect(await get("/api/search?q=JASMINE%20harbor")).toEqual([{ file: "2026-01-02-tea.md", line: "Sells jasmine tea near the pier" }]);
  expect(await get(`/api/search?q=${encodeURIComponent("ฟ้า")}`)).toHaveLength(1);
  expect(await get("/api/search?q=jasmine%20nowhere")).toEqual([]);
  expect(await get("/api/search?q=%20")).toEqual([]);
  const tea = await get("/api/note/2026-01-02-tea.md");
  expect(tea.html).toContain("<strong>jasmine</strong>");
  expect(tea.html).not.toContain("<script");
  for (const path of ["..%2Fsecret.md", "%2Fetc%2Fhosts", "2026-01-04-broken.md", ""]) expect((await fetch(`${web.url}/api/note/${path}`)).status).toBe(404);
});

test("a note that says where it stands is sent in parts, with nothing in them the page would run", async () => {
  s.write("notes/2026-01-05-bill.md", "---\nkind: todo\nwaiting: Client, 2026-01-02\nnext: Draft a reminder\n---\n# Bill\n\nOut, **not** paid.\n\n## Steps\n- [x] Sent · <img src=x onerror=alert(1)>\n- [ ] 1. Paid\n\n## Story\n- 2026-01-02 [Sent](javascript:alert(1)) · Nok · 4b1f2ac\n\n## More\n\nThe bank");
  const { note, parts, html } = await (await fetch(`${web.url}/api/note/2026-01-05-bill.md`)).json();
  expect(note.waiting).toEqual({ who: "Client", since: "2026-01-02" });
  const feed = watch("notes");
  const listed = await feed.until((m) => m.ok && m.data.notes.some((n) => n.title === "Bill"));
  expect(listed.ok && listed.data.notes.filter((n) => n.steps || n.next).map((n) => [n.title, n.next, n.steps])).toEqual([["Bill", "Draft a reminder", { done: 1, all: 2 }]]);
  await feed.close();
  expect(parts).toEqual({
    lead: "Out, <strong>not</strong> paid.",
    next: "Draft a reminder",
    diagram: "",
    options: [],
    steps: [
      { name: "Sent", detail: "&lt;img src=x onerror=alert(1)&gt;", state: "done", line: "- [x] Sent · <img src=x onerror=alert(1)>" },
      { name: "1. Paid", detail: "", state: "open", line: "- [ ] 1. Paid" },
    ],
    story: [{ date: "2026-01-02", what: "<a>Sent</a>", by: "Nok", mark: null, commits: ["4b1f2ac"] }],
  });
  expect(html).toContain("The bank");
  expect(html).not.toContain("Steps");
  expect((await (await fetch(`${web.url}/api/note/2026-01-02-tea.md`)).json()).parts).toBeNull();
  rmSync(join(s.repo, "notes/2026-01-05-bill.md"));
});

test("a note's options are sent with their pictures, which are not shown twice", async () => {
  mkdirSync(join(s.repo, "notes/2026-01-07-door/old"), { recursive: true });
  for (const f of ["blue.png", "old/red.png", "extra.png"]) writeFileSync(join(s.repo, "notes/2026-01-07-door", f), "x");
  s.write("notes/2026-01-07-door.md", "---\nkind: decision\nwaiting: owner, 2026-01-07\n---\n# Door\n\n## Options\n- [ ] *Blue* & co · calm · blue.png\n- [ ] Red · loud · notes/2026-01-07-door/old/red.png\n- [ ] Bare · gone.png\n- [ ] Page · saved as .png\n");
  const { parts, media, html } = await (await fetch(`${web.url}/api/note/2026-01-07-door.md`)).json();
  expect(parts.options.map((o: { label: string; title: string; name: string; detail: string; picture: string }) => [o.label, o.title, o.name, o.detail, o.picture])).toEqual([
    ["*Blue* & co", "Blue & co", "<em>Blue</em> &amp; co", "calm", "blue.png"],
    ["Red", "Red", "Red", "loud", "old/red.png"],
    ["Bare", "Bare", "Bare", "gone.png", null],
    ["Page", "Page", "Page", "saved as .png", null],
  ]);
  expect(media.map((m: { name: string; isPlaced: boolean }) => [m.name, m.isPlaced])).toEqual([["blue.png", true], ["extra.png", false], ["old/red.png", true]]);
  expect(html).toBe("");
  rmSync(join(s.repo, "notes/2026-01-07-door.md"));
});

test("a step is ticked from the page on the line it was seen on, and two pages ticking it end in one state", async () => {
  const text = "---\nkind: todo\nproject: harbor\n---\n# Mend\n\n- [ ] Same\n\n## Steps\n- [ ] Same\n- [ ] Same\n- [ ] Sail · $& soon\n- [ ] ~~Paint~~\n\n## Story\n- 2026-01-02 Begun\n";
  const file = "2026-01-06-mend.md";
  const read = () => readFileSync(join(s.repo, "notes", file), "utf8");
  const tick = async (at: number, line: string, name = file) => {
    const r = await post("/api/step", { file: name, at, line });
    return [r.status, (await r.json()).moved ?? null];
  };
  s.write(`notes/${file}`, text);
  expect(await tick(1, "- [ ] Same")).toEqual([200, null]);
  expect(read()).toBe(text.replace("- [ ] Same\n- [ ] Sail", "- [x] Same\n- [ ] Sail"));
  expect(await tick(1, "- [ ] Same")).toEqual([200, null]);
  expect(await tick(1, "- [ ] Same")).toEqual([409, true]);
  s.write(`notes/${file}`, text.replace("## Steps\n", "## Steps\n- [ ] First\n"));
  expect(await tick(2, "- [ ] Sail · $& soon")).toEqual([200, null]);
  expect(read()).toContain("- [x] Sail · $& soon\n");
  expect(await tick(2, "- [ ] Sail · $& soon")).toEqual([409, true]);
  expect(await tick(4, "- [ ] ~~Paint~~")).toEqual([409, true]);
  expect(await tick(0, "- [ ] a box that is not there")).toEqual([409, true]);
  expect(await tick(0, "x", "../secret.md")).toEqual([409, true]);
  const both = await Promise.all([tick(0, "- [ ] First"), tick(0, "- [ ] First")]);
  expect(both.map(([status]) => status).sort()).toEqual([200, 409]);
  s.write(`notes/${file}`, text.replace("kind: todo\n", "kind: todo\nstatus: done\n"));
  expect(await tick(2, "- [ ] Sail · $& soon")).toEqual([409, true]);
  expect((await post("/api/step", { file, at: 0, line: "- [ ] Same" }, { origin: "http://evil.example" })).ok).toBe(false);
  rmSync(join(s.repo, "notes", file));
});

test("a note shows the pictures, videos and sounds in its own folder, and no path reaches anything else", async () => {
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const put = (path: string, body: string | Buffer) => {
    mkdirSync(dirname(join(s.repo, path)), { recursive: true });
    writeFileSync(join(s.repo, path), body);
  };
  s.write("notes/2026-03-01-boat.md", "---\nkind: fact\n---\n# Boat\n\nThe hull: `shots/hull.png`, the sea: sea 2.mp4");
  s.write("notes/2026-03-02-dry.md", "---\nkind: fact\n---\n# Dry\n\nnothing");
  for (const f of ["10.png", "2.png", "shots/hull.png", "shots/spare.png", "node_modules/x/logo.png", ".hidden.png", "broken.png"]) put(`notes/2026-03-01-boat/${f}`, f === "broken.png" ? "not a picture" : PNG);
  put("notes/2026-03-01-boat/sea 2.mp4", "0123456789");
  for (const f of ["page.html", "run.js", "plan.md"]) put(`notes/2026-03-01-boat/${f}`, "x");
  put("notes/2026-03-01-boat/table.csv", "a,b\n1,2");
  put("notes/2026-03-01-boat/art.svg", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  put("secret.png", PNG);
  symlinkSync(join(s.repo, "secret.png"), join(s.repo, "notes/2026-03-01-boat/link.png"));
  symlinkSync(s.repo, join(s.repo, "notes/2026-03-01-boat/up"));
  symlinkSync(".hidden.png", join(s.repo, "notes/2026-03-01-boat/seen.png"));
  s.write("notes/2026-03-03-linked.md", "---\nkind: fact\n---\n# Linked\n\nx");
  symlinkSync(join(s.repo, "notes/2026-03-01-boat"), join(s.repo, "notes/2026-03-03-linked"));

  const boat = await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json();
  expect(boat.media.map((m: { name: string }) => m.name)).toEqual(["2.png", "10.png", "art.svg", "broken.png", "sea 2.mp4", "shots/hull.png"]);
  expect(boat.more).toBe(1);
  expect(boat.note.media).toEqual({ image: 4, video: 1, audio: 0 });
  expect(boat.html).toContain('data-media="5">shots/hull.png</button>');
  expect(boat.html).toContain('data-media="4">sea 2.mp4</button>');
  expect(await (await fetch(`${web.url}/api/note/2026-03-02-dry.md`)).json()).toMatchObject({ media: [], more: 0 });
  expect(await (await fetch(`${web.url}/api/note/2026-03-03-linked.md`)).json()).toMatchObject({ media: [], more: 0 });

  const get = (path: string, headers: Record<string, string> = {}) => fetch(`${web.url}/api/media/${path}`, { headers });
  const picture = await get("2026-03-01-boat.md/2.png");
  expect([picture.status, picture.headers.get("content-type"), (await picture.arrayBuffer()).byteLength]).toEqual([200, "image/png", PNG.length]);
  expect((await get("2026-03-01-boat.md/2.png?small")).headers.get("content-type")).toBe(typeof Bun.Image === "undefined" ? "image/png" : "image/webp");
  expect(await (await get("2026-03-01-boat.md/broken.png?small")).text()).toBe("not a picture");
  const part = await get("2026-03-01-boat.md/sea%202.mp4", { range: "bytes=3-5" });
  expect([part.status, part.headers.get("content-range"), await part.text()]).toEqual([206, "bytes 3-5/10", "345"]);
  expect((await get("2026-03-01-boat.md/art.svg")).headers.get("content-security-policy")).toMatch(/default-src 'none'.*sandbox/);
  const refused = ["", "/", "/run.js", "/table.csv", "/plan.md", "/.hidden.png", "/seen.png", "/node_modules/x/logo.png", "/link.png", "/up/secret.png", "/gone.png", "/shots", "/..%2F..%2Fsecret.png", "/%2E%2E/%2E%2E/secret.png", "/shots%5Chull.png", "/2.png%00"];
  for (const path of refused) expect([path, (await get(`2026-03-01-boat.md${path}`)).status]).toEqual([path, 404]);
  for (const note of ["..%2F2026-03-01-boat.md/2.png", "2026-03-01-boat/2.png", "2026-03-03-linked.md/2.png", "gone.md/2.png", "%2E%2E/secret.png"]) expect([note, (await get(note)).status]).toEqual([note, 404]);
  expect((await get("2026-03-01-boat.md/2.png", { "sec-fetch-site": "cross-site" })).status).toBe(403);

  expect(boat.docs.map((d: { name: string; kind: string; size: number }) => [d.name, d.kind, d.size])).toEqual([["page.html", "html", 1], ["table.csv", "csv", 7]]);
  const page = await get("2026-03-01-boat.md/page.html");
  expect([page.status, page.headers.get("content-type")]).toEqual([200, "text/html; charset=utf-8"]);
  expect(page.headers.get("content-security-policy")).toMatch(/default-src 'none'.*sandbox/);
  expect(await (await fetch(`${web.url}/api/sheet/2026-03-01-boat.md/table.csv`)).json()).toEqual({ rows: [["a", "b"], ["1", "2"]], of: 2 });
  for (const path of ["2026-03-01-boat.md/page.html", "2026-03-01-boat.md/gone.csv", "2026-03-01-boat.md/up/table.csv", "2026-03-03-linked.md/table.csv", ""]) expect([path, (await fetch(`${web.url}/api/sheet/${path}`)).status]).toEqual([path, 404]);

  s.write("notes/2026-03-04-crew.md", "---\nkind: fact\n---\n# Crew\n\nSails notes/2026-03-01-boat.md");
  s.write("notes/2026-03-05-old.md", "---\nkind: decision\nreplaced: notes/2026-03-01-boat.md\n---\n# Old boat\n\nx");
  expect((await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json()).mentions).toEqual(["2026-03-05-old.md", "2026-03-04-crew.md"]);
  expect((await (await fetch(`${web.url}/api/note/2026-03-05-old.md`)).json()).note.replaced).toBe("2026-03-01-boat.md");

  const stamp = async () => (await (await fetch(`${web.url}/api/note/2026-03-01-boat.md`)).json()).note.mediaStamp;
  const stamps = [await stamp()];
  utimesSync(join(s.repo, "notes/2026-03-01-boat/2.png"), 1, 1);
  stamps.push(await stamp());
  renameSync(join(s.repo, "notes/2026-03-01-boat/2.png"), join(s.repo, "notes/2026-03-01-boat/3.png"));
  stamps.push(await stamp());
  put("notes/2026-03-01-boat/shots/new.png", PNG);
  stamps.push(await stamp(), await stamp());
  expect(new Set(stamps).size).toBe(4);
});

test("the page closes, drops, reopens and puts back notes, touching only the status line, all of them or none", async () => {
  const text = (status: string, body: string) => `---\nkind: todo\n${status}project: harbor\n---\n# Mend the net\n\n${body}`;
  const body = "status: not this one\n\n---\nkind: idea\n---\n$& $1\n";
  s.write("notes/2026-02-01-net.md", text("status: thinking\n", body));
  s.write("notes/2026-02-02-bare.md", "---\nkind: idea\n---\n# Bare\n");
  const read = (file: string) => readFileSync(join(s.repo, "notes", file), "utf8");
  const act = async (...changes: unknown[]) => {
    const r = await post("/api/notes", { changes });
    return { status: r.status, body: await r.json() };
  };
  const net = (from: string, to: string) => ({ file: "2026-02-01-net.md", from, to });
  const bare = (from: string, to: string) => ({ file: "2026-02-02-bare.md", from, to });

  const notes = watch("notes");
  expect((await act(net("thinking", "done"), bare("open", "dropped"))).body).toEqual({ ok: true });
  expect(read("2026-02-01-net.md")).toBe(text("status: done\n", body));
  expect(read("2026-02-02-bare.md")).toBe("---\nkind: idea\nstatus: dropped\n---\n# Bare\n");
  await notes.until((m) => m.ok && m.data.notes.some((n) => n.title === "Mend the net" && n.status === "done"));
  await notes.close();

  expect(await act(net("done", "thinking"), bare("open", "done"))).toMatchObject({ status: 409, body: { ok: false, moved: true } });
  expect(read("2026-02-01-net.md")).toBe(text("status: done\n", body));
  expect((await act(net("done", "thinking"), bare("dropped", "open"))).body).toEqual({ ok: true });
  expect(read("2026-02-01-net.md")).toBe(text("status: thinking\n", body));

  s.write("elsewhere.md", "---\nkind: idea\nstatus: open\n---\n# Linked\n");
  symlinkSync(join(s.repo, "elsewhere.md"), join(s.repo, "notes/2026-02-03-linked.md"));
  expect((await act({ file: "2026-02-03-linked.md", from: "open", to: "done" })).body).toEqual({ ok: true });
  expect(lstatSync(join(s.repo, "notes/2026-02-03-linked.md")).isSymbolicLink()).toBe(true);
  expect(readFileSync(join(s.repo, "elsewhere.md"), "utf8")).toContain("status: done");

  s.write("secret.md", "---\nkind: todo\n---\n# Not a note\n");
  for (const file of ["../secret.md", "/etc/hosts", "2026-02-09-gone.md"]) expect((await act({ file, from: "open", to: "done" })).status).toBe(409);
  expect(readFileSync(join(s.repo, "secret.md"), "utf8")).toBe("---\nkind: todo\n---\n# Not a note\n");
  for (const bad of [[], [net("thinking", "deleted")], [{ file: "", from: "open", to: "done" }], [{ file: "2026-02-01-net.md", to: "done" }]]) expect((await act(...bad)).status).toBe(400);
  expect((await post("/api/notes", { changes: [net("thinking", "done")] }, { origin: "http://evil.example" })).ok).toBe(false);
  expect(read("2026-02-01-net.md")).toBe(text("status: thinking\n", body));
  expect(readdirSync(join(s.repo, "notes")).filter((f) => f.endsWith(".tmp"))).toEqual([]);
});

test("Profile says what is off or failed, and its buttons turn a source on and try it again", async () => {
  s.write("profile/collectors/tides.ts", `import { existsSync } from "node:fs";
import { defineCollector } from "../../lib/collector.ts";
export default defineCollector({ title: "Tides", order: 1, everyMinutes: 60, keep: "snapshot", defaultOn: false, async run() {
  if (!existsSync(import.meta.dir + "/../sea")) throw new Error("no sea yet");
  return { kind: "ok", files: {}, brief: "", items: [] };
} });`);
  s.write("profile/autonomy.json", JSON.stringify({ categories: [{ id: "a", name: "Paint the door", level: "tell", why: "w", source: "s" }] }));
  s.write("profile/red-lines.json", "{ not json");
  const profile = watch("profile");
  const stateOf = (m: Awaited<ReturnType<typeof profile.until>>) => (m.ok ? m.data.connections.find((c) => c.name === "Tides")?.state : undefined);
  const first = await profile.until((m) => m.ok);
  expect(stateOf(first)).toBe("off");
  expect(first.ok && first.data.usage).toBe("no-consent");
  expect(first.ok && first.data.may.map((c) => c.items.length)).toEqual([0, 1, 0, 0]);
  expect(first.ok && first.data.problems).toHaveLength(1);
  const on = await post("/api/collector", { name: "tides", act: "on" });
  expect(await on.json()).toEqual({ ok: false, why: "no sea yet", moved: false });
  await profile.until((m) => stateOf(m) === "failed");
  s.write("profile/sea", "");
  expect(await (await post("/api/collector", { name: "tides", act: "retry" })).json()).toEqual({ ok: true });
  await profile.until((m) => stateOf(m) === "on");
  await profile.close();
}, 60_000 * SLOW);

const daysBack = (n: number) => new Date(Date.now() - n * 86_400_000);
const localDate = (d: Date) => d.toLocaleDateString("sv-SE");

test("the look chosen on Profile is kept for every page, and a look that does not exist changes nothing", async () => {
  const look = async () => (await (await fetch(`${web.url}/api/me`)).json()).look;
  expect(await look()).toBe("glass");
  expect(await (await post("/api/look", { look: "candy" })).json()).toEqual({ ok: true });
  expect(await look()).toBe("candy");
  await Promise.all([post("/api/look", { look: "glass" }), Bun.sleep(5).then(() => post("/api/look", { look: "candy" }))]);
  expect(await look()).toBe("candy");
  expect((await post("/api/look", { look: "../x" })).status).toBe(400);
  expect(s.twin(["profile", "look=stone"]).code).toBe(1);
  expect(await look()).toBe("candy");
  expect(s.twin(["profile", "look=glass"]).code).toBe(0);
});

test("a character that is not there is kept as the owner's choice, and the rest of the profile still loads", async () => {
  const file = join(s.repo, "profile/twin.json");
  const before = readFileSync(file, "utf8");
  writeFileSync(file, JSON.stringify({ ...JSON.parse(before), look: "bunny" }));
  const me = await (await fetch(`${web.url}/api/me`)).json();
  writeFileSync(file, before);
  expect(me).toMatchObject({ name: JSON.parse(before).name, look: "bunny", looks: [] });
  expect(faceOf("bunny", me.looks)).toBeNull();
});

test("every look has a picture for each character in every mood", async () => {
  const pictures = new Set<string>();
  for (const look of LOOKS)
    for (const who of ["twin", "worker", "agent"] as const)
      for (const mood of ["look", "work", "ask", "stuck", "listen", "quiet", "done"] as const)
        for (const isLow of [false, true]) pictures.add(faceOf(look, [])!.body(who, mood, isLow).src);
  for (const src of pictures) {
    const r = await fetch(`${web.url}${src}`);
    expect([src, r.status, r.headers.get("content-type")]).toEqual([src, 200, "image/webp"]);
  }
});

test("an empty Growth page follows the first job from running to counted, says when chats may not be read, and leaves out jobs that never count", async () => {
  const profileFile = join(s.repo, "profile/twin.json");
  const auditFile = join(s.repo, "state/brief/audit.json");
  const [profile, audit] = [readFileSync(profileFile, "utf8"), readFileSync(auditFile, "utf8")];
  const ledger = join(s.repo, "state/audit/ledger.jsonl");
  const days = existsSync(ledger) ? readFileSync(ledger, "utf8") : "";
  const id = "1201-0900-harbor-coupon";
  const runFile = (repo: string) => JSON.stringify({ project: "harbor", repo, slug: "coupon", worktree: repo, branch: "nova/coupon", base: "main", session: "x", port: 1, id, startedAt: new Date().toISOString() });
  const put = (rel: string, text: string) => s.write(`runs/${id}/${rel}`, text);
  const refresh = () => post("/api/fix", { keys: ["nothing"], act: "restore" });
  const soonOf = (m: FeedMessage<"growth">) => (m.ok ? m.data.soon : null);
  const growth = watch("growth");
  try {
    s.write("profile/twin.json", JSON.stringify({ ...JSON.parse(profile), schedule: true }));
    s.write("state/brief/audit.json", JSON.stringify({ ...JSON.parse(audit), status: "ok", ranAt: new Date().toISOString() }));
    put("run.json", runFile(project));
    put("turn-1/prompt.md", s.brief("Fix coupon rounding"));
    put("turn-1/pid", String(process.pid));
    await refresh();
    expect(soonOf(await growth.until((m) => soonOf(m) !== null))).toEqual({ job: null, readsChats: false });

    put("run.json", runFile("/srv/harbor"));
    rmSync(join(s.repo, "runs", id, "turn-1/pid"));
    const dropped = s.write(`runs/${id}/closed.md`, "never started");
    await refresh();
    await Bun.sleep(300);
    expect(soonOf(await growth.until((m) => m.ok))?.job).toBeNull();

    rmSync(dropped);
    put("turn-1/pid", String(process.pid));
    await refresh();
    expect(soonOf(await growth.until((m) => soonOf(m)?.job != null))?.job).toEqual({ title: "Fix coupon rounding", project: "harbor", state: "working", withinHours: 18 });

    const exit = put("turn-1/exit", "0");
    await refresh();
    const done = soonOf(await growth.until((m) => soonOf(m)?.job?.state === "done"))?.job;
    if (done?.state !== "done") throw new Error("not done");
    expect(done.settlesAt).toBe(lstatSync(exit).mtimeMs + 12 * 3_600_000);
    expect(done.showsBy).toBeGreaterThanOrEqual(done.settlesAt);
    expect(done.showsBy).toBeLessThanOrEqual(done.settlesAt + 6 * 3_600_000 + 1_200_000);

    s.write("profile/twin.json", JSON.stringify({ ...JSON.parse(profile), schedule: false }));
    await refresh();
    await growth.until((m) => {
      const job = soonOf(m)?.job;
      return job?.state === "done" && job.showsBy === null;
    });

    s.write(`runs/${id}/closed.md`, "closed");
    expect(s.twin(["sync", "audit"]).out).toContain("ok");
    await refresh();
    const counted = await growth.until((m) => m.ok && m.data.soon === null);
    expect(counted.ok && counted.data.weeks.at(-1)?.runs).toBe(1);
  } finally {
    await growth.close();
    rmSync(join(s.repo, "runs", id), { recursive: true });
    writeFileSync(profileFile, profile);
    writeFileSync(auditFile, audit);
    writeFileSync(ledger, days);
  }
}, 60_000 * SLOW);

test("Growth counts the week, shows each lesson with its fix and the feedback nobody handled yet, and a skipped fix, a removed lesson and a removed note stay away until undone", async () => {
  const run = (id: string, touch: "none" | "more" | "fix", kind: string) => ({ id, project: "harbor", kind, touch, settled: true, dropped: false });
  const day = (ago: number, runs: unknown[], decisions: unknown[] = []) => JSON.stringify({ date: localDate(daysBack(ago)), prompts: 1, goAheads: 0, corrections: 0, chases: 0, asks: 0, model: null, version: null, decisions, recommended: [], runs });
  const decision = (action: string) => ({ at: daysBack(1).toISOString(), action, run: null, cause: "notification", correctedAt: null, corrected: null });
  s.write("state/audit/ledger.jsonl", `${day(9, [run("a", "none", "bug")])}\n${day(1, [run("b", "fix", "design"), run("c", "none", "design"), run("d", "more", "design")], [decision("close"), decision("answer")])}\n`);
  const miss = (key: string, said: string) => ({ key, kind: "sent-back", at: daysBack(2).toISOString(), project: "harbor", said, context: "" });
  s.write("state/audit/misses.json", JSON.stringify([miss("r/turn-2", 'They said "the button moved"'), miss("q/turn-2", "again"), miss("z/turn-2", "changed my mind"), { key: 7 }]));
  s.write("state/reflect/tags.jsonl", ["r/turn-2", "q/turn-2", "z/turn-2"].map((key) => JSON.stringify({ key, at: daysBack(2).toISOString(), project: "harbor", rule: null, cause: "c", agentFault: key !== "z/turn-2" })).join("\n"));
  s.write("state/reflect/proposals.json", JSON.stringify({ at: daysBack(1).toISOString(), handled: null, basedOn: [], proposals: [{ title: "Look before handing over", keys: ["r/turn-2", "q/turn-2"], rule: null, route: "engine", level: "check", check: "-", change: "Open it first", plain: "It opens the page first" }] }));
  s.write(`notes/${localDate(daysBack(1))}-feedback-lines.md`, `---\nkind: feedback\nstatus: open\n---\n# No lines around boxes\n\n"the lines make it look cheap"\n`);
  s.write(`notes/${localDate(daysBack(1))}-feedback-old.md`, `---\nkind: feedback\nstatus: done\n---\n# Handled\n`);

  const growth = watch("growth");
  const first = await growth.until((m) => m.ok);
  if (!first.ok) throw new Error(first.why);
  expect(first.data.weeks.map((w) => [w.runs, w.right, w.wrong, w.more]).slice(-2)).toEqual([[1, 1, 0, 0], [3, 1, 1, 1]]);
  expect(first.data.weakest).toEqual([{ kind: "design", runs: 3, right: 1 }]);
  expect(first.data.did.filter((d) => d.count).map((d) => d.action).sort()).toEqual(["answer", "close"]);
  expect(first.data.lessons).toMatchObject([{ id: "c", mistake: "C", days: 2, isLearned: false, fix: ["r/turn-2", "q/turn-2"] }]);
  expect(first.data.again).toEqual({ week: 1, before: 0 });
  expect(first.data.teach).toEqual([{ file: `${localDate(daysBack(1))}-feedback-lines.md`, title: "No lines around boxes", words: "the lines make it look cheap" }]);
  expect(first.data.fixes).toMatchObject([{ title: "Look before handing over", check: "", change: "It opens the page first", lesson: "c" }]);

  const keys = first.data.fixes[0]!.keys;
  expect(await (await post("/api/fix", { keys, act: "decline" })).json()).toEqual({ ok: true });
  await growth.until((m) => m.ok && !m.data.fixes.length);
  expect(await (await post("/api/fix", { keys, act: "restore" })).json()).toEqual({ ok: true });
  await growth.until((m) => m.ok && m.data.fixes.length === 1);
  expect((await post("/api/fix", { keys: [], act: "decline" })).status).toBe(400);

  expect(await (await post("/api/lesson", { id: "c", act: "remove" })).json()).toEqual({ ok: true });
  const without = await growth.until((m) => m.ok && !m.data.lessons.length);
  expect(without.ok && [without.data.fixes, without.data.again]).toEqual([[], { week: 0, before: 0 }]);
  expect(await (await post("/api/lesson", { id: "c", act: "restore", removedAt: null })).json()).toEqual({ ok: true });
  await growth.until((m) => m.ok && m.data.lessons.length === 1 && m.data.fixes.length === 1);
  for (const bad of [{ id: "", act: "remove" }, { id: "c", act: "restore" }, { id: "c", act: "restore", removedAt: "yesterday" }]) expect((await post("/api/lesson", bad)).status).toBe(400);
  const earlier = daysBack(9).toISOString();
  await post("/api/lesson", { id: "c", act: "restore", removedAt: earlier });
  await growth.until((m) => m.ok && m.data.lessons[0]?.removedAt === earlier);

  const file = first.data.teach[0]!.file;
  expect(await (await post("/api/notes", { changes: [{ file, from: "open", to: "dropped" }] })).json()).toEqual({ ok: true });
  await growth.until((m) => m.ok && !m.data.teach.length);
  expect(await (await post("/api/notes", { changes: [{ file, from: "dropped", to: "open" }] })).json()).toEqual({ ok: true });
  await growth.until((m) => m.ok && m.data.teach.length === 1);
  await growth.close();
}, 60_000 * SLOW);

test("the list behind Did for you shows what the worker asked, what was answered, and what the owner changed afterwards", async () => {
  const id = s.dispatch(project, "ask-and-tell", s.brief("The form asks first"), "chat-one");
  s.finish("ask-and-tell", { did: "Nothing asked yet", ledger: [] });
  for (const end = Date.now() + 10_000; !existsSync(join(s.repo, "runs", id, "turn-2", "check")) && Date.now() < end; ) await Bun.sleep(50);
  s.finish("ask-and-tell", { outcome: "needs-input", question: "Save on blur or on click?" });
  await s.reviewed(id);
  const answered = new Date();
  expect(s.twin(["followup", id], "On click: 1) keep the button 2) keep the label", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  s.finish("ask-and-tell", { outcome: "needs-approval", did: "Saved on click", pending: "Push is waiting", gates_requested: ["push"] });
  await s.reviewed(id);
  const approved = new Date();
  expect(s.twin(["followup", id, "--approve", "push"], "Push this branch", { CLAUDE_CODE_SESSION_ID: "chat-one" }).code).toBe(0);
  s.finish("ask-and-tell", { did: "Pushed the branch" });
  await s.reviewed(id);

  const decision = (at: Date, action: string, run: string, changed: { correctedAt: string; corrected: string } | null = null) => ({ at: at.toISOString(), action, run, cause: "notification", correctedAt: null, corrected: null, ...changed });
  const decisions = [
    decision(answered, "answer", id, { correctedAt: new Date().toISOString(), corrected: "not on click" }),
    decision(approved, "approve", id),
    decision(new Date(), "close", id),
    decision(new Date(answered.getTime() - 60_000), "dispatch", "harbor-ask-and-tell"),
    decision(daysBack(1), "answer", "1201-0900-harbor-gone"),
  ];
  s.write("state/audit/ledger.jsonl", `${JSON.stringify({ date: localDate(new Date()), prompts: 1, goAheads: 0, corrections: 0, chases: 0, asks: 0, model: null, version: null, decisions, recommended: [], runs: [] })}\n`);
  const got: Decided[] = await (await fetch(`${web.url}/api/decided`)).json();
  const of = (action: string, run: string | null = id) => got.find((d) => d.action === action && d.run === run);
  expect(got).toHaveLength(5);
  expect(got.map((d) => d.at)).toEqual(got.map((d) => d.at).toSorted((a, b) => b - a));
  expect(of("answer")).toMatchObject({ project: "harbor", title: "The form asks first", asked: { text: "Save on blur or on click?", list: [] }, said: { text: "On click:", list: ["keep the button", "keep the label"] }, gates: [], changed: { said: "not on click" } });
  expect(of("approve")).toMatchObject({ asked: { text: "Push is waiting" }, gates: ["push"], said: { text: "Push this branch" }, changed: null });
  expect(of("close")).toMatchObject({ asked: null, reported: { text: "Pushed the branch" }, said: null });
  expect(of("dispatch")?.said?.text).toContain("The form asks first");
  expect(of("answer", null)).toMatchObject({ project: null, title: "Harbor gone", asked: null, reported: null, said: null });
}, 60_000 * SLOW);

test("fixing one draft closes that draft only, and a plain improve closes them all", async () => {
  s.git(s.repo, "init", "-q", "-b", "work");
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "base");
  const old = daysBack(2).toISOString();
  const keys = ["r", "q", "u", "v"].map((k) => `${k}/turn-2`);
  s.write("state/audit/misses.json", JSON.stringify(keys.map((key) => ({ key, kind: "sent-back", at: old, project: "harbor", said: key, context: "" }))));
  s.write("state/reflect/tags.jsonl", keys.map((key) => JSON.stringify({ key, at: old, project: "harbor", rule: null, cause: "c", agentFault: true })).join("\n"));
  const draft = (title: string, own: string[]) => ({ title, keys: own, rule: null, route: "engine", level: "check", check: "x", change: "y" });
  s.write("state/reflect/proposals.json", JSON.stringify({ at: daysBack(1).toISOString(), handled: null, basedOn: [], proposals: [draft("one", keys.slice(0, 2)), draft("two", keys.slice(2))] }));
  const growth = watch("growth");
  const titles = (m: FeedMessage<"growth">) => (m.ok ? m.data.fixes.map((f) => f.title).join() : "");
  const poke = () => post("/api/fix", { keys: ["nothing"], act: "restore" });
  await growth.until((m) => titles(m) === "one,two");
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", `improve: look first\n\nFixed-miss: ${keys[0]}\nFixed-miss: ${keys[1]}\n\nEval-gate: pass\nEval-info: 1 run`);
  await poke();
  const after = await growth.until((m) => titles(m) === "two");
  expect(after.ok && after.data.rounds.map((r) => r.what)).toEqual([["look first"]]);
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "improve: the rest");
  await poke();
  await growth.until((m) => m.ok && titles(m) === "");
  await growth.close();
}, 60_000 * SLOW);

test("Profile says when the code last reached git, and Push sends exactly what was shown, never to a release branch", async () => {
  const remote = join(s.work, "acme", "nova.git");
  mkdirSync(remote, { recursive: true });
  s.git(remote, "init", "-q", "--bare");
  s.git(s.repo, "remote", "add", "origin", remote);
  s.git(s.repo, "push", "-q", "-u", "origin", "work");
  const head = () => s.git(s.repo, "rev-parse", "HEAD");
  const pushed = () => s.git(remote, "rev-parse", "work");
  const base = head();
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "one");
  const shown = head();
  const profile = watch("profile");
  const code = (m: FeedMessage<"profile">) => (m.ok ? m.data.saved.code : null);
  const ahead = await profile.until((m) => code(m)?.state === "ahead");
  expect(code(ahead)).toMatchObject({ commits: 1, head: shown, to: "acme/nova, work", canPush: true });
  expect(ahead.ok && ahead.data.saved.notes).toEqual({ state: "local" });

  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "two");
  expect(await (await post("/api/push", { head: shown })).json()).toMatchObject({ ok: false, moved: true });
  expect(pushed()).toBe(base);
  expect(await (await post("/api/push", { head: head() })).json()).toEqual({ ok: true });
  expect(pushed()).toBe(head());
  await profile.until((m) => code(m)?.state === "same");

  const other = join(s.work, "other");
  s.git(s.work, "clone", "-q", "-b", "work", remote, other);
  s.git(other, "commit", "-q", "--allow-empty", "-m", "from elsewhere");
  s.git(other, "push", "-q");
  const theirs = pushed();
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "three");
  expect((await (await post("/api/push", { head: head() })).json()).why).toContain("Update first");
  expect(pushed()).toBe(theirs);

  s.git(s.repo, "switch", "-q", "-c", "main");
  s.git(s.repo, "push", "-q", "-u", "origin", "main");
  s.git(s.repo, "commit", "-q", "--allow-empty", "-m", "four");
  const release = s.git(remote, "rev-parse", "main");
  expect((await (await post("/api/push", { head: head() })).json()).ok).toBe(false);
  expect(s.git(remote, "rev-parse", "main")).toBe(release);
  expect((await post("/api/push", { head: "--force" })).status).toBe(400);
  await profile.close();
}, 60_000 * SLOW);

test("every page is served with a policy that keeps other origins out", async () => {
  for (const path of ["/", "/live", "/projects", "/notes", "/growth", "/profile"]) {
    const r = await fetch(web.url + path);
    expect(r.status).toBe(200);
    expect(r.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
  }
  expect(new URL(web.url).hostname).toBe("127.0.0.1");
});

test("stopping it leaves the port free, and a second start on the same port says where the first one is", async () => {
  const own = await s.serve();
  const port = Number(new URL(own.url).port);
  const second = s.twin(["web", "--port", String(port)]);
  expect(second.out).toContain(own.url);
  expect(await own.stop()).toBe(0);
  await expect(fetch(own.url)).rejects.toThrow();
});

const press = () => {
  const p = Bun.spawn([process.execPath, "twin.ts", "web", "--open"], { cwd: s.repo, env: { ...process.env, HOME: s.home, USERPROFILE: s.home, PATH: systemPath(s.bin), TWIN_LANG: "en" }, stdout: "pipe", stderr: "pipe" });
  return Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]).then(([out, err, code]) => ({ code, err, url: out.match(/http:\S+/)?.[0] ?? "" }));
};
const openers = (body: string) => ["open", "xdg-open"].forEach((name) => stub(s.bin, name, body));

test.skipIf(isWindows)("--open pressed twice at once starts one server, opens the browser on it each time, and --stop closes it", async () => {
  const log = join(s.work, "opened");
  openers(`echo "$1" >> '${log}'`);
  const [a, b] = await Promise.all([press(), press()]);
  expect([a.code, b.code, a.err]).toEqual([0, 0, ""]);
  expect(b.url).toBe(a.url);
  expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([a.url, a.url]);
  expect(await (await fetch(`${a.url}/api/me`)).json()).toMatchObject({ canAct: true });
  expect(s.twin(["web", "--stop"]).out).toContain(a.url);
  await Bun.sleep(300);
  await expect(fetch(a.url)).rejects.toThrow();
  expect(s.twin(["web", "--stop"]).code).toBe(0);
}, 40_000 * SLOW);

test.skipIf(isWindows)("a browser that will not open says where the page is", async () => {
  openers("exit 3");
  const r = await press();
  expect(r.code).toBe(1);
  expect(r.err).toMatch(/Open it yourself: http:\/\/127\.0\.0\.1:\d+/);
  s.twin(["web", "--stop"]);
}, 40_000 * SLOW);

test.skipIf(isWindows)("--open passes over a read-only page on the same folder and refuses to open one", async () => {
  openers("exit 0");
  const readOnly = Bun.spawn([process.execPath, "twin.ts", "web"], { cwd: s.repo, env: { ...process.env, HOME: s.home, USERPROFILE: s.home, TWIN_READ_ROOT: s.repo }, stdout: "pipe" });
  const first = new TextDecoder().decode((await readOnly.stdout.getReader().read()).value).match(/http:\S+/)?.[0];
  const r = await press();
  expect([r.code, r.err]).toEqual([0, ""]);
  expect(r.url).not.toBe(first!);
  expect(s.twin(["web", "--open"], "", { TWIN_READ_ROOT: s.repo }).code).toBe(1);
  s.twin(["web", "--stop"]);
  readOnly.kill();
  await readOnly.exited;
}, 40_000 * SLOW);

test("a server started by --open closes itself once nobody is there, never under an open page or a hidden one that says it is", async () => {
  const idle = Bun.spawn([process.execPath, "twin.ts", "web", "--port", String(freePort()), "--idle", "1500"], { cwd: s.repo, env: { ...process.env, HOME: s.home }, stdout: "pipe" });
  const url = new TextDecoder().decode((await idle.stdout.getReader().read()).value).match(/http:\S+/)?.[0];
  const page = new AbortController();
  const feed = await fetch(`${url}/api/feed/live`, { signal: page.signal });
  await feed.body!.getReader().read();
  await Bun.sleep(2_500);
  expect(idle.exitCode).toBeNull();
  page.abort();
  for (let i = 0; i < 5; i++) {
    await Bun.sleep(500);
    expect((await fetch(`${url}/api/here`)).status).toBe(200);
  }
  expect(idle.exitCode).toBeNull();
  expect(await idle.exited).toBe(0);
}, 20_000 * SLOW);

test("a wrong --idle or an unknown flag is refused", () => {
  for (const args of [["--idle", "0"], ["--idle", "-5"], ["--idle", "soon"], ["--idle"], ["--opne"], ["--open", "--port", "4800"], ["--stop", "--open"]]) expect(s.twin(["web", ...args]).code).toBe(1);
});

test("reading another twin's folder is for the web page only", () => {
  const r = s.twin(["runs"], "", { TWIN_READ_ROOT: s.work });
  expect(r.code).toBe(1);
  expect(r.err).toContain("TWIN_READ_ROOT");
});
