import { afterAll, expect, test } from "bun:test";
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tailLines } from "../lib/dispatch.ts";
import type { Note } from "../lib/notes.ts";
import { parseRepos, renderRepos } from "../lib/repos.ts";
import { createFeed } from "../lib/web/feed.ts";
import { ASK_LIST_HEAD } from "../lib/marks.ts";
import { openAskIn } from "../lib/web/asks.ts";
import { ideasFrom, type Seen } from "../lib/web/ideas.ts";
import { readBrief, sentWords, spoken, titleOf, withoutChecks } from "../lib/web/brief.ts";
import { repoName } from "../lib/web/git.ts";
import { ownerWords, type Tag } from "../lib/misses.ts";
import { partsOf } from "../lib/web/self.ts";
import { commandWords, doingIn, roleOf, shorten } from "../lib/web/doing.ts";
import { noteOf } from "../lib/briefs.ts";
import { readSheet } from "../lib/web/sheet.ts";
import { hasMovedOn, planOf, questionsIn } from "../lib/web/jobs.ts";
import { toHtml } from "../lib/web/markdown.ts";
import { DAYS, nextStep, rowsOf } from "../lib/web/projects.ts";
import { connectionsOf, type CollectorState, mayOf, skillRows, triggerOf } from "../lib/web/profile.ts";
import { createUsage, servicesOf } from "../lib/web/usage.ts";
import { PACE_MS, readPulses } from "../lib/web/pulse.ts";
import { CLOCK_SLACK_MS, historyOf, isOwnerOrder, turnSender } from "../lib/decisions.ts";
import { keptIn, type Lesson, lessonsOf, plainName, saidAgain } from "../lib/lessons.ts";
import { readLines } from "../lib/transcript.ts";
import type { Task } from "../lib/steps.ts";
import { stepsOf } from "../lib/web/steps.ts";
import type { Sent } from "../web/feed.ts";
import { sinceOf } from "../web/format.ts";
import { changeOf, offerOf } from "../web/ui/release.ts";
import { isHarness } from "../lib/counted.ts";
import { countedBy } from "../lib/web/soon.ts";
import type { FirstJob, GrowthData, Job, LiveData, NoteRow, Sub, Week } from "../lib/web/types.ts";
import { gazeTo } from "../web/live/gaze.ts";
import { type ChatBox, FACE, jobPath, layout, pointAt, PORT, subPlaces } from "../web/live/geometry.ts";
import { advance, changeKind, type Edge, type Lanes, newEdge, nextLight } from "../web/live/lights.ts";
import { cardPlace, homeView, openView, spotsOf } from "../web/growth/sky.ts";
import { approvedOf, cameBack, changedOf, isKind, learnedLine, standing, curve, firstJobLine, headline as weekHeadline, kindIn, momentOf, placeOf, pointsOf, whenOf as decidedWhen } from "../web/growth/words.ts";
import { brokenConnections, firstSkills, knowingOf, trouble } from "../web/profile/words.ts";
import { asideOf, attachedOf, changesFor, datedOf, groups, heading, mediaUrl, saidOf, shortTitle, tabsOf, turnOf, undoOf, waitOf, whenOf } from "../web/notes/list.ts";
import { trunks } from "../web/live/paint.ts";
import { chatNote, crewOf, headline, kindOf, moodOf, needsYou, tally, visible } from "../web/live/scene.ts";
import { removeDir, workDir } from "./system.ts";
import type { Picked } from "../lib/web/frame-talk.ts";
import { changeText, fixText, ideasText, wishText } from "../web/my/words.ts";

const dir = workDir("twin-web-units-");
afterAll(() => removeDir(dir));

test("numbered questions become one question each, and a numbered list of finished work does not", () => {
  expect(questionsIn("ต้องตอบก่อน: 1. ย้ายคืนนี้ไหม 2) เก็บกี่วัน หรือลบเลย (3) ใครกดปุ่ม?")).toEqual({ text: "ต้องตอบก่อน:", list: ["ย้ายคืนนี้ไหม", "เก็บกี่วัน หรือลบเลย", "ใครกดปุ่ม?"] });
  expect(questionsIn("1. moved the files 2. ran the tests 3. pushed").list).toEqual([]);
  expect(questionsIn("Use version 2. or stay?")).toEqual({ text: "Use version 2. or stay?", list: [] });
  for (const whole of ["Should the timeout be 1.5 or 2.5 seconds?", "Should we support React 1.x or 2.x?", "ใช้ระยะ 1.5 หรือ 2.5 วินาที?"]) expect(questionsIn(whole)).toEqual({ text: whole, list: [] });
  expect(questionsIn("1.ย้ายคืนนี้ไหม 2.เก็บกี่วันหรือลบ").list).toHaveLength(2);
  expect(questionsIn("")).toEqual({ text: "", list: [] });
});

test("the title, note and plan come from the head of the brief, not from text quoted below it", () => {
  const brief = "ชนิด: plan\nเป้าหมาย: Plan the move\nอ้างอิง: notes/2026-01-02-move.md, src/a.ts\n\nเป้าหมาย: something quoted";
  expect(readBrief(brief).goal).toBe("Plan the move");
  expect(noteOf(brief)).toBe("2026-01-02-move.md");
  expect(planOf("plan-move", brief)).toBe("docs/plans/plan-move.md");
  expect(planOf("fix-it", brief)).toBeNull();
  expect(readBrief("no head at all")).toEqual({ goal: "", rows: [], more: "" });
});

test("a job is called by its title line, and an older one by its own short name", () => {
  const of = (prompt: string, slug: string, project = "harbor") => titleOf(prompt, { slug, project });
  expect(of("title: Fix the save button\nชนิด: bug", "save-button")).toBe("Fix the save button");
  expect(of("ชนิด: bug\nเป้าหมาย: ปุ่มบันทึกใช้ได้\n\ntitle: quoted below", "save-button")).toBe("Save button");
  expect(of("", "bump-2026-12-21")).toBe("Bump 2026-12-21");
  expect(of("", "plan-harbor-move-the-files")).toBe("Plan: move the files");
  expect(of("", "harbor")).toBe("Harbor");
});

test("the brief reads as what the owner asked, without the lines twin adds for the worker", () => {
  const got = readBrief("title: Fix it\nชนิด: bug\nขนาด: เล็ก\nเป้าหมาย: ปุ่มใช้ได้\nอ้างอิง: -\nเสร็จเมื่อ: กดแล้วบันทึก · รีโหลดแล้วยังอยู่\nอาการ: กดแล้วเงียบ\nบนมือถือ\nหมายเหตุ: https://example.com/a: ดูก่อน\n\nรายละเอียด\n- ข้อหนึ่ง\n\nงานชนิด bug. Run it.\n\nledger ของทุก report");
  expect(got.goal).toBe("ปุ่มใช้ได้");
  expect(got.rows).toEqual([
    { label: "What is wrong", lines: ["กดแล้วเงียบ\nบนมือถือ"] },
    { label: "Done when", lines: ["กดแล้วบันทึก", "รีโหลดแล้วยังอยู่"] },
    { label: "Kind", lines: ["bug"] },
    { label: "Size", lines: ["เล็ก"] },
    { label: "หมายเหตุ", lines: ["https://example.com/a: ดูก่อน"] },
  ]);
  expect(got.more).toContain("ข้อหนึ่ง");
  expect(got.more).not.toMatch(/งานชนิด|ledger/);
});

test("a secret on a line of its own is hidden in the brief, and the names of the secrets a job may use are not", () => {
  const { rows } = readBrief("title: Fix it\nเป้าหมาย: ok\npassword: hunter2\nรหัสผ่าน: hunter3\nAPI key: hunter4\nsecret: gitlab-demo");
  expect(JSON.stringify(rows)).not.toContain("hunter");
  expect(rows.find((r) => r.label === "Secrets it may use")?.lines).toEqual(["gitlab-demo"]);
});

test("a check twin sent along with the owner's message is left out, and the message stays whole", () => {
  expect(withoutChecks("d3 has no proof\nd4 neither\nแล้วรายงานใหม่\n\nMake it blue\n\nand larger")).toBe("Make it blue\n\nand larger");
});

test("two parts of the same name can both be opened", () => {
  expect(partsOf("# x\n\nA teacher.\n\n## Talk (short)\n\na\n\n## Talk (long)\n\nb\n\n## You\n\nc").map((p) => p.title)).toEqual(["You", "Talk", "Talk 2", "You 2"]);
});

test("who the twin is reads as named parts, with the text only Claude needs left out", () => {
  const parts = partsOf("<EXTREMELY_IMPORTANT>\nYou work for your owner.\nBase directory: /x\n\n# nova-mode\n\nA teacher in Trang.\n\n## Talk (overrides more)\n\n- Short\n\n## เส้นห้ามข้าม\n\n- ห้ามลบ\n</EXTREMELY_IMPORTANT>\n");
  expect(parts.map((p) => p.title)).toEqual(["You", "Talk", "Never"]);
  expect(parts[0]!.html).toContain("A teacher in Trang.");
  expect(parts.map((p) => p.html).join()).not.toMatch(/IMPORTANT|Base directory/);
  expect(partsOf("")).toEqual([]);
});

test("markdown cannot run code, load a picture or link anywhere but the web and mail", () => {
  const html = toHtml('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[a](javascript:alert(1)) [b](/api/me) [c](https://example.com) ![pic](https://example.com/a.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |');
  expect(html).not.toMatch(/<script|<img|javascript:|href="\/api/i);
  expect(html).toContain('href="https://example.com"');
  expect(html).toContain("<table>");
});

test("a file name in a note opens that attachment, and nothing else becomes a button", () => {
  const names = ["a.png", "big a.png", "shots/a.png", "<b>&.png"];
  const opened = (markdown: string) => [...toHtml(markdown, { note: "2026-01-01-n.md", names }).matchAll(/data-media="(\d+)">([^<]*)<\/button>/g)].map((m) => [Number(m[1]), m[2]]);
  expect(opened("See `a.png`, big a.png (shots/a.png) and notes/2026-01-01-n/a.png.")).toEqual([[0, "a.png"], [1, "big a.png"], [2, "shots/a.png"], [0, "notes/2026-01-01-n/a.png"]]);
  expect(opened("`<b>&.png`")).toEqual([[3, "&lt;b&gt;&amp;.png"]]);
  expect(opened("[a.png](a.png) [the big one](big%20a.png)")).toEqual([[0, "a.png"], [1, "the big one"]]);
  expect(opened("other/a.png aa.png a.png.bak a.pngs ../a.png https://example.com/a.png [a.png](https://example.com)")).toEqual([]);
  expect(toHtml("a.png")).not.toContain("<button");
});

test("a note named in a note becomes a link with its title, and a name with no note stays text", () => {
  const titles: Record<string, string> = { "2026-01-02-tea.md": "Tea <b>house</b>" };
  const linked = (markdown: string) => [...toHtml(markdown, { note: "2026-01-01-n.md", names: ["a.png"], titleOf: (f) => titles[f] ?? null }).matchAll(/data-note="([^"]*)"[^>]*>(.*?)<\/a>/g)].map((m) => [m[1], m[2]]);
  const tea = ["2026-01-02-tea.md", "Tea &lt;b&gt;house&lt;/b&gt;"];
  expect(linked("See notes/2026-01-02-tea.md, `2026-01-02-tea.md` and [[2026-01-02-tea]].")).toEqual([tea, tea, tea]);
  expect(linked("[the tea](notes/2026-01-02-tea.md) [again](2026-01-02-tea.md)")).toEqual([["2026-01-02-tea.md", "the tea"], ["2026-01-02-tea.md", "again"]]);
  expect(linked("notes/2026-01-09-gone.md x/notes/2026-01-02-tea.md notes/2026-01-02-tea/plan.md [x](https://example.com/2026-01-02-tea.md)")).toEqual([]);
});

test("a file and a note named in one breath never end up inside each other", () => {
  const docs = [{ name: "(2026-01-02-b.md).pdf", kind: "pdf" as const, at: 1, size: 1 }, { name: "2026-01-02-b.md.pdf", kind: "pdf" as const, at: 1, size: 1 }];
  const html = toHtml("See `(2026-01-02-b.md).pdf` and `2026-01-02-b.md.pdf` and 2026-01-02-b.md", { note: "2026-01-01-n.md", names: [], docs, titleOf: () => "B" });
  expect(html.match(/<a /g)).toHaveLength(3);
  expect(html).not.toMatch(/<a [^>]*<a |<a [^>]*>[^<]*<a /);
});

test("a picture shows in the text only when it is the note's own, whatever its name and caption hold", () => {
  const media = [{ name: "a b.png", kind: "image" as const, at: 7, isPlaced: true }, { name: "shots/c.png", kind: "image" as const, at: 8, isPlaced: true }, { name: "v.mp4", kind: "video" as const, at: 9, isPlaced: true }];
  const html = (markdown: string) => toHtml(markdown, { note: "2026-01-01-n.md", names: media.map((m) => m.name), media });
  expect(html("![The door](<a b.png>)")).toContain('data-media="0" aria-label="Open The door"><img src="/api/media/2026-01-01-n.md/a%20b.png?v=7" alt="" loading="lazy"><span>The door</span></button>');
  for (const named of ["shots/c.png", "./shots/c.png", "2026-01-01-n/shots/c.png", "notes/2026-01-01-n/shots/c.png"]) expect(html(`![](${named})`)).toContain('data-media="1"');
  for (const named of ["https://example.com/a.png", "gone.png", "../2026-01-02-n/a.png", "v.mp4", "/api/me"]) expect(html(`![pic](${named})`)).not.toContain("<img");
  expect(html('![x" onerror="alert(1) <img src=x onerror=alert(1)>](<a b.png>)').match(/<img/g)).toHaveLength(1);
  expect(html('![x" onerror="alert(1)](<a b.png>)')).not.toMatch(/ onerror="/);
});

test("a table is read with quotes, line breaks and other separators in its cells, and stops at 200 rows", () => {
  expect(readSheet('\uFEFFGoal,,Note\r\n"Learn, ""well""",,"two\nlines"\r\n,,\r\nEnd')).toEqual({ rows: [["Goal", "Note"], ['Learn, "well"', "two\nlines"], ["End", ""]], of: 3 });
  expect(readSheet("a;b\n1,5;2").rows).toEqual([["a", "b"], ["1,5", "2"]]);
  expect(readSheet("a\tb").rows).toEqual([["a", "b"]]);
  expect(readSheet("")).toEqual({ rows: [], of: 0 });
  const long = readSheet(Array.from({ length: 250 }, (_, i) => `${i},x`).join("\n"));
  expect([long.rows.length, long.of]).toEqual([200, 250]);
  expect(readSheet('"never closed,1\n2').of).toBe(1);
});

test("a transcript is read from its end, whole lines only, however long one line is", () => {
  const file = join(dir, "long.jsonl");
  const lines = ["first", "ก".repeat(300_000), "third", "x".repeat(700_000), "last"];
  writeFileSync(file, `${lines.join("\n")}\n`);
  expect([...tailLines(file)]).toEqual(lines.toReversed());
  writeFileSync(file, "");
  expect([...tailLines(file)]).toEqual([]);
});

test("tool calls are counted once each while a transcript grows, and only the last ten minutes set the pace", () => {
  const file = join(dir, "calls.jsonl");
  const now = Date.parse("2026-01-02T10:00:00Z");
  const call = (at: number) => `{"timestamp":"${new Date(at).toISOString()}","content":[{"type":"tool_use"}]}\n`;
  writeFileSync(file, call(now - 2 * PACE_MS) + call(now - 1_000));
  const read = readPulses(null);
  expect(read(file, now)).toEqual({ calls: 2, recent: 1, startedAt: now - 2 * PACE_MS, last: null, spokeAt: null });
  const next = call(now);
  appendFileSync(file, next.slice(0, 20));
  expect(read(file, now).calls).toBe(2);
  appendFileSync(file, next.slice(20));
  expect(read(file, now)).toMatchObject({ calls: 3, recent: 2 });
  expect(read(join(dir, "gone.jsonl"), now).calls).toBe(0);
});

test("a worker's last action and last words keep their own times while its transcript grows", () => {
  const file = join(dir, "words.jsonl");
  const now = Date.parse("2026-01-02T10:00:00Z");
  const row = (minutes: number, type: string, content: unknown) => `${JSON.stringify({ type, timestamp: new Date(now - minutes * 60_000).toISOString(), message: { content: [content] } })}\n`;
  const text = { type: "text", text: "Reading the form" };
  const tests = { type: "tool_use", name: "Bash", input: { command: "bun test" } };
  writeFileSync(file, row(50, "assistant", text) + row(40, "assistant", tests) + row(30, "user", text));
  const read = readPulses(null);
  expect(read(file, now)).toMatchObject({ last: { text: "Running the tests", at: now - 40 * 60_000 }, spokeAt: now - 50 * 60_000 });
  appendFileSync(file, row(5, "assistant", { type: "tool_use", name: "TaskUpdate", input: {} }) + "not json\n");
  expect(read(file, now)).toMatchObject({ last: { text: "Running the tests", at: now - 40 * 60_000 }, spokeAt: now - 50 * 60_000 });
  appendFileSync(file, row(1, "assistant", text));
  expect(read(file, now).spokeAt).toBe(now - 60_000);
});

test("the step bar counts the worker's own steps in order, never the routine ones, and stays away when they are few", () => {
  const task = (id: string, subject: string, status = "pending"): Task => ({ id, subject, status, description: "" });
  const routine = ["1. `how` over the affected subsystem.", "3a. Blocking first steps.", "Bug fix 2. Binary-search the cause", "`architect` for parallel design exploration.", "Verify on the matching surface.", "Run **Opening a PR**.", "Skill: tdd", "Skills: deslop, verify", "no-comments before review", "Independent review (someone)", "Checkpoint: Blocking first steps"].map((s, i) => task(`${i + 20}`, s, "in_progress"));
  expect(stepsOf([...routine, task("10", "Push the branch"), task("2", "Move the form", "completed"), task("9", "Save on `click`", "in_progress")])).toEqual({ title: "Save on click", done: 1, of: 3 });
  expect(stepsOf([...routine, task("1", "Move the form", "completed"), task("2", "Save on click", "completed"), task("3", "Push", "completed")])).toEqual({ title: null, done: 3, of: 3 });
  expect(stepsOf([...routine, task("1", "Move the form"), task("2", "Push")])).toBeNull();
  expect(stepsOf(["However long the title, clamp it", "Architecture note in docs", "Push"].map((s, i) => task(`${i}`, s)))).toMatchObject({ of: 3 });
  expect(stepsOf([])).toBeNull();
});

test("a sentence is dropped once the work is five minutes past it, or when it is from an earlier turn", () => {
  const startedAt = 1_000_000;
  const spokeAt = startedAt + 1_000;
  const after = (ms: number) => ({ text: "Running the tests", at: spokeAt + ms });
  expect(hasMovedOn({ startedAt, spokeAt, last: after(5 * 60_000) })).toBe(false);
  expect(hasMovedOn({ startedAt, spokeAt, last: after(5 * 60_000 + 1) })).toBe(true);
  expect(hasMovedOn({ startedAt, spokeAt, last: null })).toBe(false);
  expect(hasMovedOn({ startedAt, spokeAt: startedAt - 1, last: null })).toBe(true);
  expect(hasMovedOn({ startedAt, spokeAt: null, last: null })).toBe(true);
});

test("a sent answer finds its run in the text, in a variable set before it, or in each turn of a loop", () => {
  const file = join(dir, "sent.jsonl");
  const [a, b, c] = ["1223-1000-harbor-a", "1223-1000-harbor-b", "1223-1000-harbor-c"];
  const ran = (command: string) => {
    writeFileSync(file, JSON.stringify({ type: "assistant", timestamp: "2026-01-02T10:00:00Z", message: { content: [{ type: "tool_use", id: "x", name: "Bash", input: { command } }] } }));
    return historyOf([file]).commands.map((x) => `${x.action} ${x.run}`);
  };
  expect(ran(`bun twin.ts followup ${a} "like ${b}"`)).toEqual([`answer ${a}`]);
  expect(ran(`R="${a}"; bun twin.ts followup $R "like ${b}"; R=${c}; bun twin.ts status $R`)).toEqual([`answer ${a}`]);
  expect(ran(`R=${a}\nbun twin.ts followup "$R" --approve push "ok"\nR=${b}\nbun twin.ts close \${R}`)).toEqual([`approve ${a}`, `close ${b}`]);
  expect(ran(`for r in ${a} ${b}; do bun twin.ts followup $r "go"; done`)).toEqual([`answer ${a}`, `answer ${b}`]);
  expect(ran('bun twin.ts followup $R "go"')).toEqual(["answer null"]);
});

test("a file is read line by line, across chunks, inside a long line and without a last newline", () => {
  const file = join(dir, "lines.jsonl");
  const lines = ["first", "", "ก".repeat(900_000), "x".repeat(1024 * 1024 - 7), "last"];
  writeFileSync(file, lines.join("\n"));
  expect([...readLines(file)]).toEqual(lines);
  writeFileSync(file, "");
  expect([...readLines(file)]).toEqual([]);
});

test("a new version introduces itself once, waits after that, and an update says what changed when the page is back", () => {
  const next = { version: "0.7.0", changes: [], hold: null };
  const engine = { version: "0.6.0", changes: [], check: null };
  const never = { offered: null, from: null };
  expect(offerOf({ ...engine, next }, never)).toBe("new");
  expect(offerOf({ ...engine, next }, { offered: "0.7.0", from: null })).toBe("seen");
  expect(offerOf({ ...engine, next: { ...next, version: "0.8.0" } }, { offered: "0.7.0", from: null })).toBe("new");
  expect(offerOf({ ...engine, next: { ...next, version: null } }, never)).toBe("seen");
  expect(offerOf({ ...engine, next: null }, never)).toBe("none");
  expect(offerOf({ ...engine, version: "0.7.0", next: null }, { offered: "0.7.0", from: "0.6.0" })).toBe("updated");
  expect(offerOf({ ...engine, next }, { offered: "0.7.0", from: "0.6.0" })).toBe("seen");
});

test("a change splits into its headline and the rest", () => {
  expect(changeOf("Not now takes any card off the band. Close job is only in the side panel.")).toEqual({ head: "Not now takes any card off the band", more: "Close job is only in the side panel." });
  expect(changeOf("Run bun twin.ts update, e.g. now. Then open Live.")).toEqual({ head: "Run bun twin.ts update, e.g. now", more: "Then open Live." });
  expect(changeOf("One line only")).toEqual({ head: "One line only", more: null });
  expect(changeOf("…2 more in CHANGELOG.md")).toEqual({ head: "…2 more in CHANGELOG.md", more: null });
});

test("a turn belongs to who sent it, not to the next one sent a moment later, and a clock a little behind is forgiven", () => {
  const sent = (at: number, cause: "owner" | "notification") => ({ at: new Date(at), action: "answer" as const, run: "r", cause, isOrder: false, said: "" });
  const [first, second] = [100_000, 101_000];
  const both = [sent(first - 200, "notification"), sent(second - 200, "owner")];
  expect(turnSender(both, "r", 0, first)).toBe("twin");
  expect(turnSender(both, "r", first, second)).toBe("owner");
  expect(turnSender([sent(first + 500, "owner")], "r", 0, first)).toBe("owner");
  expect(turnSender([sent(first + CLOCK_SLACK_MS + 1, "owner")], "r", 0, first)).toBeNull();
  expect(turnSender(both, "other", 0, first)).toBeNull();
  expect(turnSender([{ ...sent(first, "notification"), isOrder: true }], "r", 0, first)).toBe("owner");
});

test("an order the owner gave and the twin only passed on is not a decision of the twin's, by the flag or by how it begins", () => {
  for (const order of ['เจ้าของสั่ง "เริ่มเลย" ให้เปลี่ยนแนว', "เจ้าของให้ลงงานนี้ถึง uat แล้ว", 'คำตอบเจ้าของ: "เอา B"', 'Owner: "ship it"', "The owner picked B", "ทำตามที่เจ้าของสั่ง: เอา B"]) expect([order, isOwnerOrder(order)]).toEqual([order, true]);
  for (const own of ["gamo ตอบแทนเจ้าของ: เลือก A ตามที่เจ้าของเลือกไว้", "Decided for the owner: keep A", "ตอบข้อที่ถาม: เอา A ไม่เอา B (เจ้าของสั่งแล้วว่าห้ามยาวขึ้น)", "The owner has not answered, so keep A", "อย่า push จนกว่าเจ้าของสั่ง ทำแค่ commit", "รอเจ้าของสั่งก่อน", "ไม่ใช่เรื่องที่เจ้าของสั่ง ตัดออก", "เจ้าของจะดูเองทีหลัง ทำข้อ 2 ต่อเลย", "เจ้าของน่าจะชอบแบบ A มากกว่า เลือก A", "Owner will review later, go with A", "The owner can decide later; for now use option B", "owner-only route: return 403 for others", "Keep the button", ""]) expect([own, isOwnerOrder(own)]).toEqual([own, false]);

  const at = (s: number) => new Date(Date.parse("2026-01-05T10:00:00Z") + s * 1000).toISOString();
  const bash = (s: number, command: string) => JSON.stringify({ type: "assistant", timestamp: at(s), message: { content: [{ type: "tool_use", id: `t${s}`, name: "Bash", input: { command } }] } });
  const file = join(dir, "orders.jsonl");
  const run = (n: number) => `0105-10${String(n).padStart(2, "0")}-harbor-x`;
  writeFileSync(
    file,
    [
      JSON.stringify({ type: "user", timestamp: at(0), message: { content: "<task-notification> done" } }),
      bash(1, `bun twin.ts followup ${run(1)} --owner "Keep the button"`),
      bash(2, `bun twin.ts followup ${run(2)} --fix 'Owner: "it moved again"'`),
      bash(3, `bun twin.ts followup ${run(3)} <<'EOF'\nOwner: ship it\nEOF`),
      bash(4, `bun twin.ts followup ${run(4)} "Keep the button --owner"`),
      bash(5, `bun twin.ts followup ${run(5)} <<'EOF'\nKeep the button\nEOF`),
      bash(6, `bun twin.ts close --owner ${run(6)}`),
      bash(7, `bun twin.ts close ${run(7)}`),
      bash(8, `bun twin.ts followup ${run(8)} "$(cat <<'EOF'\nOwner: ship it\nEOF\n)"`),
      bash(9, `bun twin.ts followup "${run(9)}" --owner "Keep the button"`),
      bash(10, `bun twin.ts followup ${run(10)} <<< "Owner: ship it"`),
      bash(11, `bun twin.ts followup ${run(11)} --approve push && echo "Owner told"`),
    ].join("\n"),
  );
  expect(historyOf([file]).decisions.map((d) => d.run)).toEqual([run(4), run(5), run(7), run(11)]);
});

const tagged = (key: string, date: string, cause: string, extra: Partial<Tag> = {}): Tag => ({ key, at: `${date}T05:00:00.000Z`, project: "harbor", rule: null, cause, agentFault: true, said: `about ${key}`, ...extra });
const improved = (hash: string, date: string, what: string, ...fixed: string[]) => ({ hash, at: `${date}T06:00:00.000Z`, what, fixed });

test("a lesson counts the days since it was last said, is learned at 14, and tells what was changed for it and when", () => {
  const tags = [tagged("a", "2026-01-01", "no-look"), tagged("b", "2026-01-10", "no-look"), tagged("c", "2026-01-06", "wrong-tab"), tagged("d", "2026-01-19", "taste", { agentFault: false }), tagged("e", "2026-01-19", "untagged")];
  const commits = [improved("h1", "2026-01-05", "look first", "a"), improved("h2", "2026-01-07", "close tabs"), improved("h3", "2026-01-08", "nothing to do with it")];
  const named = { names: [{ id: "no-look", mistake: "Did not look", short: "No look", habit: "Look first" }], changes: [{ commit: "h2", at: commits[1]!.at, did: "Tabs are closed", causes: ["wrong-tab"] }] };
  const lessons = lessonsOf(tags, named, { commits, fixes: [{ keys: ["b", "z"] }], removed: {}, today: "2026-01-20" });
  expect(lessons.map((l) => [l.id, l.days, l.isLearned])).toEqual([["no-look", 10, false], ["wrong-tab", 14, true]]);
  const [noLook, wrongTab] = [lessons[0]!, lessons[1]!];
  expect(noLook).toMatchObject({ mistake: "Did not look", fix: ["b", "z"] });
  expect(noLook.events.map((e) => [e.kind, e.text])).toEqual([["said", "about a"], ["changed", "look first"], ["said", "about b"]]);
  expect([cameBack(noLook), standing(noLook)]).toEqual([true, "Came back"]);
  expect(wrongTab).toMatchObject({ mistake: "Wrong tab", habit: "Wrong tab", fix: null });
  expect(wrongTab.events.map((e) => e.text)).toEqual(["about c", "Tabs are closed"]);
  expect([cameBack(wrongTab), standing(wrongTab)]).toEqual([false, "14 days"]);
  expect(lessonsOf([], named, { commits, fixes: [], removed: {}, today: "2026-01-20" })).toEqual([]);
  expect(plainName("a_b-c")).toBe("A b c");
});

test("saying it again counts only a mistake that was already corrected before, in the week it was said", () => {
  const tags = [tagged("a", "2026-01-01", "x"), tagged("b", "2026-01-12", "x"), tagged("c", "2026-01-12", "y"), tagged("d", "2026-01-13", "x", { agentFault: false }), tagged("e", "2026-01-05", "x")];
  const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
  expect(saidAgain(tags, at("2026-01-10"), at("2026-01-17"))).toBe(1);
  expect(saidAgain(tags, at("2026-01-03"), at("2026-01-10"))).toBe(1);
  expect(saidAgain([], 0, at("2026-01-17"))).toBe(0);
});

test("a removed lesson stays away until it is said again, and then starts over from that day", () => {
  const removed = { "no-look": "2026-01-10T12:00:00.000Z" };
  const before = [tagged("a", "2026-01-01", "no-look"), tagged("b", "2026-01-10", "no-look"), tagged("c", "2026-01-06", "wrong-tab")];
  const named = { names: [], changes: [{ commit: "h", at: "2026-01-05T00:00:00.000Z", did: "Looks first", causes: ["no-look"] }] };
  const shown = (tags: Tag[]) => lessonsOf(tags.filter(keptIn(removed)), named, { commits: [], fixes: [], removed, today: "2026-01-20" }).map((l) => [l.id, l.days, l.events.length, l.removedAt]);
  expect(shown(before)).toEqual([["wrong-tab", 14, 1, null]]);
  expect(shown([...before, tagged("d", "2026-01-18", "no-look")])).toEqual([["no-look", 2, 1, removed["no-look"]], ["wrong-tab", 14, 1, null]]);
});

const lesson = (id: string, days: number, extra: Partial<Lesson> = {}): Lesson => ({ id, mistake: id, short: id, habit: id, days, isLearned: days >= 14, events: [{ kind: "said", at: 0, project: null, text: "" }], fix: null, removedAt: null, ...extra });

test("the Growth title holds from no lesson to all of them", () => {
  const said = (learned: number, all: number) => Object.values(learnedLine(learned, all, "nova")).join("");
  expect([said(0, 0), said(0, 3), said(1, 3), said(21, 32), said(5, 5), said(1, 1), said(0, 1)]).toEqual([
    "Nothing taught yet.",
    "None of the 3 things you taught nova has stuck yet.",
    "1 of the 3 things you taught nova has stuck.",
    "21 of the 32 things you taught nova have stuck.",
    "All 5 things you taught nova have stuck.",
    "The one thing you taught nova has stuck.",
    "The one thing you taught nova has not stuck yet.",
  ]);
});

test("every lesson the map has room for gets its own place on its ring, however many there are", () => {
  for (const [late, learned] of [[0, 0], [1, 1], [2, 30], [11, 21], [60, 90]] as const) {
    const lessons = [...Array.from({ length: late }, (_, i) => lesson(`late${i}`, i % 14)), ...Array.from({ length: learned }, (_, i) => lesson(`ok${i}`, 14 + i))];
    const spots = [...spotsOf(lessons, null).values()];
    const places = new Set(spots.map((s) => `${s.x.toFixed(1)} ${s.y.toFixed(1)}`));
    expect([places.size, spots.filter((s) => s.ring === "out").length, spots.filter((s) => s.ring === "in").length]).toEqual([spots.length, Math.min(late, 25), Math.min(learned, 40)]);
    expect(spots.every((s) => Number.isFinite(s.x) && Number.isFinite(s.y))).toBe(true);
  }
  expect(spotsOf([lesson("new", 14), lesson("old", 20)], "new").get("new")?.ring).toBe("out");
});

test("the map and an open story stay inside the window at every size", () => {
  const inset = { left: 28, right: 444, top: 142, bottom: 52, hasNames: true };
  for (const size of [{ w: 1024, h: 700 }, { w: 1280, h: 720 }, { w: 1920, h: 1080 }]) {
    const home = homeView(size, inset);
    expect(home.x - 484 * home.k).toBeGreaterThanOrEqual(0);
    expect(home.x + 484 * home.k).toBeLessThanOrEqual(size.w - 444 + 1);
    for (const x of [-250, 250]) {
      const place = cardPlace({ x, y: 120 }, 560);
      const { k, x: ox, y: oy } = openView(size, place, 560);
      expect(ox + place.x * k).toBeGreaterThanOrEqual(0);
      expect(ox + (place.x + 440) * k).toBeLessThanOrEqual(size.w);
      expect(oy + (place.y + 560) * k).toBeLessThanOrEqual(size.h);
    }
  }
});

test("answers to check are the ones a worker asked for, not every message the twin sent", () => {
  const asked = { action: "answer" as const, asked: { text: "A or B?", list: [] } };
  const sent = { action: "answer" as const, asked: null };
  expect([isKind(asked, "check"), isKind(sent, "check"), isKind(sent, "answer"), isKind({ action: "close", asked: null }, "check"), isKind(sent, "all")]).toEqual([true, false, true, false, true]);
  expect(kindIn("check")).toBe("check");
});

test("the time of a last action reads as just now, minutes or hours", () => {
  const now = Date.parse("2026-01-02T10:00:00Z");
  expect([0, 59_000, 60_000, 26 * 60_000, 135 * 60_000, -5_000].map((ms) => sinceOf(now - ms, now))).toEqual(["Just now", "Just now", "1 min ago", "26 min ago", "2 h 15 min ago", "Just now"]);
});

test("a feed sends the latest state to a new page, stays silent when nothing changed, and reports a failure in words", async () => {
  let value: unknown = "a";
  const feed = createFeed(() => {
    if (value instanceof Error) throw value;
    return value;
  }, 5);
  const got: string[] = [];
  const leave = feed.subscribe((m) => got.push(m));
  await Bun.sleep(40);
  expect(got).toEqual(['{"ok":true,"data":"a"}']);
  value = new Error("disk is full");
  await Bun.sleep(40);
  expect(got.at(-1)).toBe('{"ok":false,"why":"disk is full"}');
  leave();
  const count = got.length;
  value = "b";
  await Bun.sleep(30);
  expect(got).toHaveLength(count);
});

test("a page opened after everyone left never gets the state from before", async () => {
  let value = "old";
  const feed = createFeed(async () => {
    const now = value;
    await Bun.sleep(20);
    return now;
  }, 5);
  feed.subscribe(() => {})();
  await Bun.sleep(40);
  value = "new";
  const got: string[] = [];
  const leave = feed.subscribe((m) => got.push(m));
  await Bun.sleep(40);
  leave();
  expect(got).toEqual(['{"ok":true,"data":"new"}']);
});

const edge = (key: string, chat: string, kind: Edge["kind"]): Edge => ({ ...newEdge({ key, chat, job: key, part: "job", kind, calls: 40 }, 0, 0.1, false), length: 500 });

test("a chat never has two lights on its lines at once, and every working or asking job gets its turn", () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const edges = [edge("a1", "a", "live"), edge("a2", "a", "ask"), edge("a3", "a", "live"), edge("b1", "b", "live"), edge("b2", "b", "done"), edge("b3", "b", "held")];
  const lanes: Lanes = new Map();
  const seen = new Set<string>();
  for (let clock = 0, i = 0; clock < 120; clock += 1 / 60, i++) {
    advance(edges, lanes, clock, 1 / 60, { opened: null, hover: null }, random);
    if (i === 3000) changeKind(edges, edges[1]!, "held", clock);
    if (i === 3300) changeKind(edges, edges[1]!, "live", clock);
    for (const chat of ["a", "b"]) expect(edges.filter((e) => e.chat === chat).flatMap((e) => e.pulses).length).toBeLessThanOrEqual(1);
    for (const e of edges) if (e.pulses.length) seen.add(e.key);
  }
  expect([...seen].sort()).toEqual(["a1", "a2", "a3", "b1"]);
  expect(nextLight([edge("d", "d", "done")], new Map())).toBeNull();
});

const chats = (sizes: number[], text = 300, tall = 64): ChatBox[] =>
  sizes.map((n, i) => ({ key: `c${i}`, w: text, h: i % 2 ? 64 : tall, jobs: Array.from({ length: n }, (_, k) => ({ key: `c${i}j${k}`, w: k % 3 ? 244 : 292, h: 180 + (k % 4) * 30, crewH: (k % 5) * 70, subs: Array.from({ length: 9 }, (_, s) => `s${s}`), subH: 60 })) }));

test("no card, crew or name overlaps another, and no line runs through one, with one job or forty, narrow or wide, open or closed", () => {
  for (const sizes of [[1], [1, 1, 1], [3, 2], [5], [12, 9, 1, 18]])
    for (const width of [760, 1440, 2400])
      for (const [text, tall] of [[90, 64], [300, 82], [300, 100], [354, 260]] as const)
        for (const opened of [null, "c0j0"]) {
          const plan = layout(chats(sizes, text, tall), opened, width);
          const names = plan.chats.map((c) => ({ l: c.x + FACE / 2, r: c.x - FACE / 2 + c.w, t: c.y - FACE / 2, b: c.y - FACE / 2 + c.h }));
          const cards = plan.jobs.map((j) => ({ l: j.x - j.w / 2, r: j.x + j.w / 2, t: j.y, b: j.y + j.h + j.crewH }));
          const boxes = [...cards, ...plan.chats.map((c, i) => ({ ...names[i]!, l: c.x - FACE / 2 }))];
          const first = plan.jobs[0]!;
          if (opened) for (const p of subPlaces(first, 9, 60)) boxes.push({ l: p.x, r: p.x + 244, t: p.y, b: p.y + 60 });
          boxes.forEach((a, i) => boxes.slice(i + 1).forEach((b) => expect(a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b).toBe(false)));
          expect(Math.min(...boxes.map((b) => b.l))).toBeGreaterThanOrEqual(plan.bounds.left - (opened ? 500 : 0));
          for (const j of plan.jobs) {
            const chat = plan.chats[j.chat]!;
            const path = jobPath(chat, j);
            const [x, y] = pointAt(path, path.len);
            expect([Math.round(x), Math.round(y)]).toEqual([Math.round(j.x - j.w / 2 + PORT), Math.round(j.y)]);
            for (let at = path.trunk; at < path.len - 1; at += 6) {
              const [px, py] = pointAt(path, at);
              expect([...cards, ...names].some((o) => px > o.l && px < o.r && py > o.t && py < o.b)).toBe(false);
            }
          }
        }
  expect(layout([], null, 1440).jobs).toEqual([]);
});

test("one line runs from you to a chat however many jobs it sent, in the colour of the job that needs you", () => {
  const path = jobPath({ x: 100, y: 130, h: 64, rowY: 240 }, { x: 200, y: 240, port: -84, gutter: null });
  const at = (key: string, kind: Edge["kind"], lit: number) => ({ path, e: { ...edge(key, "a", kind), lit } });
  const [only, ...more] = trunks([at("a1", "live", 1.5), at("a2", "ask", 1), at("a3", "done", 1)]);
  expect(more).toEqual([]);
  expect(only?.e).toMatchObject({ kind: "ask", lit: 1.5 });
});

const job = (id: string, state: Job["state"], finishedAt: number | null = null): Job => ({ id, state, finishedAt, turn: 1, project: "p", title: id, now: "", last: null, steps: null, answers: { twin: 0, you: 0, unknown: 0, changed: 0 }, need: null, startedAt: 0, activeAt: 0, isQuiet: false, pace: 0, subs: [], landing: { in: null, next: null } });
const sub = (id: string, isRunning: boolean): Sub => ({ id, role: "Reviewer", title: id, now: "", isRunning, calls: 1, startedAt: 0, activeAt: 0 });

test("a worker's face says its state, and an answer on its way makes it listen", () => {
  const sent = (state: Sent["state"]): Sent => ({ turn: 1, label: "", body: { run: "a", turn: 1, reply: { kind: "approve" } }, ...(state === "held" ? { state, until: 0 } : state === "failed" ? { state, why: "", moved: false } : { state }) });
  expect(moodOf({ ...job("a", "working"), now: "Reading" }, null)).toBe("work");
  expect(moodOf(job("a", "working"), null)).toBe("listen");
  expect(moodOf({ ...job("a", "working"), now: "Reading", isQuiet: true }, null)).toBe("quiet");
  expect(moodOf(job("a", "asking"), null)).toBe("ask");
  expect(moodOf(job("a", "stuck"), null)).toBe("stuck");
  expect(moodOf(job("a", "asking"), sent("held"))).toBe("listen");
  expect(moodOf(job("a", "asking"), sent("failed"))).toBe("ask");
  expect(moodOf(job("a", "ship"), null)).toBe("done");
});

test("a face looks toward the mouse, fully from afar, less when it is close, and straight ahead when it is on the face", () => {
  const face = { x: 500, y: 500 };
  expect(gazeTo(face, { x: 900, y: 500 })).toEqual({ x: 1, y: 0 });
  expect(gazeTo(face, { x: 500, y: 100 })).toEqual({ x: 0, y: -1 });
  expect(gazeTo(face, { x: 420, y: 500 })).toEqual({ x: -0.5, y: 0 });
  expect(gazeTo(face, face)).toEqual({ x: 0, y: 0 });
  const far = gazeTo(face, { x: 5000, y: 3000 });
  expect(Math.hypot(far.x, far.y)).toBeCloseTo(1);
});

test("a crew of any size stays short: three working agents in full, the rest counted", () => {
  const crew = (on: number, off: number) => crewOf({ ...job("a", "working"), subs: [...Array.from({ length: on }, (_, i) => sub(`on${i}`, true)), ...Array.from({ length: off }, (_, i) => sub(`off${i}`, false))] });
  expect(crew(1, 7)).toMatchObject({ working: [{ id: "on0" }], moreWorking: { count: 0 }, done: { count: 7 } });
  const big = crew(12, 33);
  expect([big.working.length, big.moreWorking.count, big.moreWorking.faces.length, big.done.count, big.done.faces.length]).toEqual([3, 9, 3, 33, 5]);
  expect([chatNote([job("a", "working")]), chatNote([job("a", "working"), job("b", "done"), job("c", "ship")])]).toEqual(["Sent 1 worker", "Sent 3 workers, 2 finished"]);
});

test("what an agent does now comes from its newest step, in its own words where it wrote some", () => {
  const line = (...tools: [string, object][]) => JSON.stringify({ type: "assistant", message: { content: tools.map(([name, input]) => ({ type: "tool_use", name, input })) } });
  expect(doingIn(line(["Read", { file_path: "/a/b/save_form.ts" }], ["Bash", { command: "x", description: "Typecheck the project." }]))).toBe("Typecheck the project");
  expect(doingIn(line(["Read", { file_path: "/a/b/save_form.ts" }], ["TaskUpdate", {}]))).toBe("Reading save_form.ts");
  expect(doingIn(line(["WebFetch", { url: "not a url" }]))).toBe("Reading a web page");
  expect(doingIn(line(["mcp__chrome-devtools__click", {}]))).toBe("Checking in the browser");
  expect(doingIn(line(["Bash", { command: 7 }]))).toBe("Running a command");
  for (const nothing of ["{ half", "null", "{}", '{"message":{"content":"text"}}', line(["TaskUpdate", {}])]) expect(doingIn(nothing)).toBeNull();
  expect(doingIn(line(["Read", { file_path: "/a.ts" }], ["mcp__design-tool__get_frame", {}]))).toBe("Using a connected tool");
  expect(doingIn(line(["WebFetch", { url: "file:///etc/x" }]))).toBe("Reading a web page");
  expect(doingIn(line(["Bash", { description: `Log in with ghp_${"a1".repeat(15)}` }]))).toBe("Log in with [ซ่อน]");
});

test("a command nobody described gets a phrase only when the phrase is true", () => {
  const cases: [string, string][] = [
    ["cd app && CI=1 bun test a.ts 2>&1 | tail -5", "Running the tests"],
    ["bunx tsc --noEmit", "Checking types"],
    ["git -C '/a b' diff main | head", "Reading the changes"],
    ["cat a.ts; ls 2>/dev/null", "Reading files"],
    ["sed -n 1,20p a.ts", "Reading files"],
    ["rg 'a > b; rm x' src", "Searching the code"],
    ["git commit -m 'fix login log'", "Working with git"],
    ["git push origin nova/activity-log", "Working with git"],
    ["git checkout -b show-hidden", "Working with git"],
    ["cat > src/a.ts <<'EOF'\nbun test\nEOF", "Running a command"],
    ["cat <<E\nbun test\nE", "Running a command"],
    ["sed -i '' s/a/b/ x.ts", "Running a command"],
    ["cd x && rm -rf y | head", "Running a command"],
    ["ls && rm -rf y", "Running a command"],
    ["curl https://example.com | jq .", "Running a command"],
    ["npm run dev | tail", "Running a command"],
    ["find . -name x -delete", "Running a command"],
    ["find . -name x -exec rm {} +", "Running a command"],
    ["./run.sh", "Running a command"],
    ["", "Running a command"],
  ];
  expect(cases.map(([command]) => [command, commandWords(command)])).toEqual(cases);
});

test("a long step is cut between words, Thai too, and a role is named in plain words", () => {
  expect(shorten("Fixed. Rechecking it in the browser now")).toBe("Fixed. Rechecking it in the browser now");
  expect(shorten("Checking the calendar first. Then the month view.")).toBe("Checking the calendar first");
  expect(shorten("Compare the files, e.g. the save form")).toBe("Compare the files, e.g. the save form");
  const thai = shorten("กำลังตรวจหน้าปฏิทินทั้งเดือน".repeat(9));
  expect(thai.length).toBeLessThanOrEqual(90);
  expect(thai).toEndWith("…");
  expect(shorten("x".repeat(400))).toHaveLength(90);
  expect(shorten("  \n ")).toBe("");
  expect([roleOf("thermo-nuclear-review-subagent", "Round 2"), roleOf("general-purpose", "Design review round 3"), roleOf("general-purpose", ""), roleOf("db-migration-agent", "x")]).toEqual(["Reviewer", "Design review round 3", "Agent", "Db migration"]);
});

const data = (...jobs: Job[]): LiveData => ({ seesChats: true, chats: [{ id: "c", name: "c", isOpen: true, ask: null, jobs }] });

const asking = (...jobs: Job[]): LiveData => ({ seesChats: true, chats: [{ id: "c", name: "c", isOpen: true, ask: { kind: "question", text: "Ship it?", more: 0, at: 0, desktopId: null }, jobs }] });

test("a chat with a question stays on the board without any job, and a paused job stays but asks for nothing", () => {
  expect(visible(asking(), false, 0, null)).toHaveLength(1);
  const [chat] = visible(data(job("p", "paused", 0)), false, 100 * 60_000, null);
  expect(chat?.jobs).toHaveLength(1);
  expect([needsYou(chat!, () => null), needsYou(asking().chats[0]!, () => null), needsYou(data(job("a", "stuck")).chats[0]!, () => null)]).toEqual([false, true, true]);
  expect([moodOf(job("p", "paused"), null), kindOf(job("p", "paused"), null)]).toEqual(["done", "done"]);
});

test("the headline counts who waits, who works and who is finished, in plain grammar", () => {
  const words = (d: LiveData) => Object.values(headline(tally(d, () => null))).filter(Boolean).join(" ");
  expect(words(data(job("a", "asking"), job("b", "working"), job("c", "done"), job("d", "ship")))).toBe("1 job needs you. 1 more is working. 2 are finished.");
  expect(words(data(job("a", "asking"), job("b", "stuck")))).toBe("2 jobs need you.");
  expect(words(data(job("a", "working")))).toBe("1 job is working. Nobody is stuck.");
  expect(words(data(job("a", "done")))).toBe("Nothing is running. 1 is finished.");
  expect(words({ seesChats: true, chats: [] })).toBe("Nothing is running.");
  expect(words(asking())).toBe("1 chat needs you.");
  expect(words(asking(job("b", "working")))).toBe("1 chat needs you. 1 job is working.");
  expect(words(asking(job("a", "stuck"), job("b", "working"), job("p", "paused")))).toBe("1 chat and 1 job need you. 1 more is working. 1 is paused.");
  expect(words(data(job("p", "paused"), job("c", "done")))).toBe("Nothing is running. 1 is paused. 1 is finished.");
});

test("a job that finished long ago leaves the board unless the owner asks for finished ones or followed a link to it", () => {
  const now = 100 * 60_000;
  const d = data(job("old", "done", 0), job("new", "done", now - 1_000), job("busy", "working"));
  const ids = (showsOver: boolean, asked: string | null) => visible(d, showsOver, now, asked).flatMap((c) => c.jobs.map((j) => j.id));
  expect(ids(false, null)).toEqual(["new", "busy"]);
  expect(ids(false, "old")).toEqual(["old", "new", "busy"]);
  expect(ids(true, null)).toEqual(["old", "new", "busy"]);
  expect(visible(data(job("old", "done", 0)), false, now, null)).toEqual([]);
});

test("the list of projects written by the collector reads back as it was", () => {
  const repos = [
    { name: "harbor", branch: "main", dirty: 3, ahead: 1, lastCommitDays: 0, hasSession: true, remote: "github" },
    { name: "empty-one", branch: "", dirty: 0, ahead: 0, lastCommitDays: null, hasSession: false, remote: "none" },
  ];
  expect(parseRepos(`# title (2)\n\n${renderRepos(repos)}\n`)).toEqual(repos);
  expect(parseRepos("")).toEqual([]);
});

const AT = "2026-03-10T05:00:00.000Z";
const says = (...content: object[]) => JSON.stringify({ type: "assistant", timestamp: AT, message: { id: "m1", content } });
const call = (id: string, name: string, input: object = {}) => ({ type: "tool_use", id, name, input });
const result = (id: string) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
const typed = (text: string, more: object = {}) => JSON.stringify({ type: "user", message: { content: text }, ...more });
const wrapUp = (input: object) => says(call("w", "mcp__ccd_turn__wrap_up", input));
const closing = says({ type: "text", text: "Done." });
const chat = (status: "busy" | "idle" | "waiting", ...lines: string[]) => openAskIn(lines.toReversed(), status);

test("a chat's question is open from the moment it is asked until the owner says something, whatever else is written after it", () => {
  const asked = [typed("Fix it"), wrapUp({ ask: "Ship it?", recap: "Fixed." }), result("w"), closing];
  expect(chat("idle", ...asked)).toEqual({ kind: "question", text: "Ship it?", more: 0, at: Date.parse(AT) });
  expect(chat("idle", ...asked, typed("<command-name>/reload-plugins</command-name>"), typed("caveat", { isMeta: true }))?.text).toBe("Ship it?");
  expect(chat("idle", ...asked, typed("Yes"))).toBeNull();
  expect(chat("busy", ...asked, typed("Yes"), closing)).toBeNull();
  expect(chat("idle", ...asked, typed("<command-name>/ship</command-name>"), typed("The skill", { isMeta: true }), closing)).toBeNull();
  const notice = typed("<task-notification>done</task-notification>", { origin: { kind: "task-notification" } });
  const peer = typed("Report", { isMeta: true, origin: { kind: "peer" } });
  for (const status of ["idle", "busy"] as const) {
    expect(chat(status, ...asked)?.text).toBe("Ship it?");
    for (const row of [notice, peer, typed("<bash-input>ls</bash-input>", { origin: { kind: "human" } }), typed("Summary", { isCompactSummary: true })]) {
      expect(chat(status, ...asked, row)?.text).toBe("Ship it?");
      expect(chat(status, ...asked, row, says(call("b", "Bash", { command: "ls" })), result("b"), closing)?.text).toBe("Ship it?");
    }
    expect(chat(status, ...asked, notice, wrapUp({ ask: "Land it?" }), result("w"), closing)?.text).toBe("Land it?");
    expect(chat(status, ...asked, notice, wrapUp({ recap: "Nothing left." }), result("w"), closing)).toBeNull();
    expect(chat(status, ...asked, typed("<command-name>/reload-plugins</command-name>"), notice, closing)?.text).toBe("Ship it?");
    expect(chat(status, ...asked, notice, typed("Yes", { origin: { kind: "human" } }), closing)).toBeNull();
  }
  expect(chat("idle", ...asked, typed("Next"), wrapUp({ recap: "Nothing left." }), result("w"), closing)).toBeNull();
  expect(chat("idle", typed("Hi"), closing)).toBeNull();
  for (const damaged of ["", "{ half", '{"type":"user"}', '{"type":"assistant","message":{"content":[null]}}']) expect(chat("idle", ...asked, damaged)?.text).toBe("Ship it?");
});

test("a chat that stops for the owner says what it stopped for: a question, a plan, a permission, a new session or an error", () => {
  const ask = call("q", "AskUserQuestion", { questions: [{ question: "Red or blue?" }, { question: "How big?" }] });
  expect(chat("waiting", typed("Go"), says(ask))).toMatchObject({ kind: "question", text: "Red or blue?", more: 1 });
  expect(chat("busy", typed("Go"), says(ask), result("q"))).toBeNull();
  expect(chat("waiting", typed("Go"), says(call("p", "ExitPlanMode", { plan: "\n# Move the menu\n\nFirst" })))).toMatchObject({ kind: "plan", text: "It has a plan for you to approve: Move the menu" });
  const push = call("b", "Bash", { command: "git push", description: "Push the branch" });
  expect(chat("waiting", typed("Go"), says(push))).toMatchObject({ kind: "permission", text: "It needs your OK for this step: Push the branch" });
  expect(chat("busy", typed("Go"), says(push))).toBeNull();
  expect(chat("waiting", typed("Go"), says(push), says(call("c", "Bash", { command: "ls" })))).toMatchObject({ kind: "permission", text: "It needs your OK to go on." });
  expect(chat("waiting", typed("Go"), says(push), says(call("c", "Bash", { command: "ls" })), result("c"))).toMatchObject({ text: "It needs your OK for this step: Push the branch" });
  expect(chat("busy", typed("Go"), says(ask).replace("m1", "m0"), result("q"), says(push))).toBeNull();
  expect(chat("waiting", typed("Go"), says(push), result("b"), says(call("c", "Bash", { command: "ls", description: "List the files" })))).toMatchObject({ text: "It needs your OK for this step: List the files" });
  expect(chat("waiting", typed("Go", { timestamp: AT }))).toEqual({ kind: "permission", text: "It needs your OK to go on.", more: 0, at: Date.parse(AT) });
  const offer = (initiation: string) => says(call("s", "mcp__ccd_session__start_session", { initiation, title: "Move the menu" }));
  expect(chat("busy", typed("Go"), offer("offer"))).toMatchObject({ kind: "question", text: "Start a new session for “Move the menu”?" });
  expect(chat("busy", typed("Go"), offer("user_asked"))).toBeNull();
  const failed = JSON.stringify({ type: "assistant", timestamp: AT, isApiErrorMessage: true, message: { content: [{ type: "text", text: "You've hit your weekly limit" }] } });
  expect(chat("idle", typed("Go"), failed)).toMatchObject({ kind: "error", text: "It stopped on an error. You've hit your weekly limit" });
  expect(chat("idle", typed("Go"), failed, typed("Again"), closing)).toBeNull();
  expect(chat("busy", typed("Go"), failed)).toMatchObject({ kind: "error" });
  expect(chat("busy", typed("Go"), failed, typed("done", { origin: { kind: "task-notification" } }))).toBeNull();
});

const note = (file: string, over: Partial<Note>): Note => ({ file, title: file, kind: "todo", status: "open", project: "harbor", ...over });
const NOON = new Date("2026-03-10T12:00:00").getTime();

test("up next is the todo with the nearest date, then a todo, then the plan, then an idea, and only a past date is late", () => {
  const plans = new Map([["harbor", "/go phase 2 ตาม docs/plans/harbor.md"]]);
  const step = (...notes: Note[]) => nextStep("harbor", notes, plans, NOON);
  expect(step(note("a.md", {}), note("b.md", { due: "2026-03-08", title: "harbor: Pay the invoice" }), note("c.md", { due: "2026-03-09" }))).toEqual({ text: "Pay the invoice", tag: "Late", days: 2, note: "b.md" });
  expect(step(note("b.md", { due: "2026-03-10" }))).toMatchObject({ tag: "To do", days: 0 });
  expect(step(note("d.md", { status: "done" }), note("e.md", { project: "lantern" }), note("i.md", { kind: "idea" }))).toEqual({ text: "phase 2", tag: "Next", days: null, note: null });
  expect(nextStep("harbor", [note("i.md", { kind: "idea", status: "thinking" })], new Map(), NOON)).toMatchObject({ tag: "Idea", note: "i.md" });
  expect(nextStep("harbor", [], new Map(), NOON)).toBeNull();
});

test("a job lands on the day it started, the oldest and today's included, and a project at work comes first", () => {
  const at = (days: number, clock: string) => new Date(new Date(`2026-03-10T${clock}`).getTime() - days * 86_400_000).toISOString();
  const start = (project: string, days: number, clock = "09:00:00") => ({ project, startedAt: at(days, clock) });
  const rows = rowsOf([start("busy", 0, "00:00:01"), start("busy", 0), start("busy", 29, "23:59:00"), start("busy", 30), start("small", 3), { project: "bad", startedAt: "nonsense" }], ["small"], [], new Map(), NOON);
  expect(rows.map((r) => r.project)).toEqual(["small", "busy"]);
  expect(rows[1]!.days).toEqual(Array.from({ length: DAYS }, (_, i) => (i === 0 ? 1 : i === DAYS - 1 ? 2 : 0)));
});

const row = (over: Partial<NoteRow>): NoteRow => ({ file: "2026-03-01-a.md", title: "a", kind: "todo", status: "open", project: null, date: "2026-03-01", due: null, waiting: null, next: null, steps: null, replaced: null, stages: null, changedAt: 0, media: { image: 0, video: 0, audio: 0 }, mediaStamp: "", ...over });

test("a row says what is attached in one short word", () => {
  const said = (image: number, video: number, audio: number) => attachedOf(row({ media: { image, video, audio } }));
  expect([said(0, 0, 0), said(1, 0, 0), said(3, 0, 0), said(0, 2, 0), said(0, 0, 1), said(2, 1, 0)]).toEqual(["", "1 image", "3 images", "2 videos", "1 sound", "3 files"]);
  expect(mediaUrl("2026-01-01-n.md", { name: "shots/50% #1?.png", at: 7 }, true)).toBe("/api/media/2026-01-01-n.md/shots/50%25%20%231%3F.png?v=7&small");
});

test("a note is late only after its day has passed and only while it is open", () => {
  const when = (over: Partial<NoteRow>) => whenOf(row(over), NOON);
  expect(when({ due: "2026-03-09" })).toEqual({ text: "1 day late", tone: "late" });
  expect(when({ due: "2026-03-10" })).toEqual({ text: "Today", tone: "due" });
  expect(when({ due: "2026-03-11" })).toEqual({ text: "Tomorrow", tone: "due" });
  expect(when({ due: "2026-03-09", status: "done" })).toEqual({ text: "1 Mar", tone: "written" });
  const dated = (over: Partial<NoteRow>) => datedOf(row(over), NOON);
  expect([dated({ due: "2026-03-09" }), dated({ due: "2026-03-10" }), dated({ due: "2026-03-11" }), dated({ due: "2027-01-02" }), dated({ date: "2026-03-09" }), dated({ due: "2026-03-09", status: "done" })]).toEqual(["Due yesterday", "Due today", "Due tomorrow", "Due 2 Jan 2027", "Written yesterday", "Written 1 Mar, done"]);
  expect(tabsOf([row({}), row({ status: "done" }), row({ kind: "meeting" })]).map((t) => `${t.name} ${t.count}`)).toEqual(["To do 1", "Decisions 0", "Ideas 0", "Facts 0", "Feedback 0", "Meetings 1"]);
});

const used = (id: string, at: number, name: string, input: Record<string, unknown>) => JSON.stringify({ type: "assistant", timestamp: new Date(at).toISOString(), message: { content: [{ type: "tool_use", id, name, input }] } });

test("skills are counted once per use inside 30 days, and only new lines are read the next time", async () => {
  const dir = workDir("twin-usage-");
  const file = join(dir, "harbor", "chat.jsonl");
  mkdirSync(join(dir, "harbor"));
  mkdirSync(join(dir, "-private-tmp-try"));
  const now = Date.now();
  const ago = (days: number) => now - days * 86_400_000;
  const typed = JSON.stringify({ type: "user", timestamp: new Date(ago(2)).toISOString(), message: { content: "<command-message>paint</command-message>\n<command-name>/paint</command-name>" } });
  const quoted = JSON.stringify({ type: "user", timestamp: new Date(ago(1)).toISOString(), message: { content: 'the log says "name":"Skill" and <command-name>/paint</command-name>' } });
  const paint = used("t1", ago(1), "Skill", { skill: "paint" });
  writeFileSync(file, `${[used("t0", ago(31), "Skill", { skill: "paint" }), paint, paint, typed, quoted, "{ half a line", used("t2", ago(3), "Bash", { command: "gh pr list" })].join("\n")}\n`);
  writeFileSync(join(dir, "-private-tmp-try", "x.jsonl"), `${used("t9", ago(1), "Skill", { skill: "paint" })}\n`);
  const usage = createUsage(dir);
  expect(usage.isReady()).toBe(false);
  await usage.scan(now);
  expect(usage.isReady()).toBe(true);
  expect(usage.uses("paint", now)).toBe(2);
  expect(usage.lastUsed("github")).toBe(ago(3));
  expect(usage.lastUsed("figma")).toBeNull();
  const next = used("t3", now, "Skill", { skill: "paint" });
  appendFileSync(file, next.slice(0, 40));
  await usage.scan(now);
  appendFileSync(file, `${next.slice(40)}\n`);
  await usage.scan(now);
  expect(usage.uses("paint", now)).toBe(3);
  await createUsage(join(dir, "nowhere")).scan(now);
  const locked = join(dir, "locked");
  mkdirSync(locked);
  chmodSync(locked, 0o000);
  chmodSync(file, 0o000);
  const careful = createUsage(dir);
  await careful.scan(now);
  expect(careful.isReady()).toBe(true);
  chmodSync(locked, 0o755);
  rmSync(dir, { recursive: true });
});

test("a service counts as used when a tool reached it, not when its name was written somewhere", () => {
  expect(servicesOf("Bash", { command: "cd app && gh pr list" })).toEqual(["github"]);
  expect(servicesOf("Bash", { command: "baton run -e 'await page.goto(\"https://trello.com/b/1\")'" })).toEqual(["chrome", "trello"]);
  expect(servicesOf("Bash", { command: "echo see https://trello.com and run through gh" })).toEqual([]);
  expect(servicesOf("Write", { content: "https://figma.com" })).toEqual([]);
  expect(servicesOf("mcp__framelink-figma__get_figma_data", {})).toEqual(["figma"]);
  expect(servicesOf("WebFetch", { url: "https://github.com/a/b" })).toEqual(["github"]);
  expect(servicesOf("Bash", {})).toEqual([]);
});

const collector = (id: string, over: Partial<CollectorState> = {}): CollectorState => ({ id, title: id, isOwner: false, isOn: false, unmet: null, needsOtherSystem: false, row: null, ...over });
const failedRow = (name: string, why: string): CollectorState["row"] => ({ name, title: name, order: 1, status: "error", ranAt: new Date(NOON).toISOString(), why, dir: "", inBrief: true, body: "", items: [] });

test("a source that is off can be turned on, one for another system is not offered, and a failure shows once", () => {
  const states = [collector("calendar"), collector("inbox", { needsOtherSystem: true }), collector("deps", { unmet: "no folder" }), collector("disk"), collector("radar", { isOn: true, row: failedRow("radar", "ENOTFOUND") }), collector("tides", { isOwner: true, isOn: true })];
  const seen = (asSkill: string[]) => connectionsOf(states, (s) => (s === "github" ? NOON : null), true, new Set(asSkill)).map((c) => `${c.name} ${c.state}`);
  expect(seen([])).toEqual(["GitHub on", "Chrome on", "Radar failed", "Tides on", "Calendar off", "Dependencies off"]);
  expect(seen(["radar"])).not.toContain("Radar failed");
  expect(connectionsOf(states, () => null, false, new Set()).find((c) => c.name === "Dependencies")).toMatchObject({ blocked: "no folder" });
});

test("the profile names what failed, and a failed skill is never cut from the short list", () => {
  const skill = (name: string, description = "") => ({ skill: { file: "", folder: name, source: "engine" as const, name, description, invocable: true, yaml: true, body: "" }, isOwn: true });
  const failure = { collector: "radar", why: "getaddrinfo ENOTFOUND", at: NOON - 86_400_000 };
  const rows = skillRows([...Array.from({ length: 12 }, (_, i) => skill(`s${i}`)), skill("radar")], (n) => (n === "radar" ? 0 : 5), [failure]);
  expect(firstSkills(rows).map((r) => r.name)).toContain("radar");
  expect(firstSkills(rows)).toHaveLength(10);
  expect(trouble(brokenConnections(connectionsOf([collector("calendar"), collector("radar", { isOn: true, row: failedRow("radar", "ENOTFOUND") })], () => null, false, new Set())), NOON)).toBe("Radar could not connect today");
  expect(trouble([], NOON)).toBeNull();
  expect(triggerOf('News. Use for "radar", "ข่าว AI", "what is new".', "radar", "th")).toBe("ข่าว AI");
  expect(triggerOf('News. Use for "radar", "ข่าว AI", "what is new".', "radar", "en")).toBe("what is new");
  expect(triggerOf('Meetings. Use for "สรุปประชุม".', "meeting", "en")).toBeNull();
  expect(triggerOf("No quotes here", "radar", "en")).toBeNull();
});

test("the profile counts the subjects the twin is sure of and names the least known first", () => {
  const known = [{ topic: "work", sure: 3 }, { topic: "chat", sure: 0 }, { topic: "team", sure: 1 }, { topic: "tools", sure: 3 }, { topic: "day", sure: 2 }, { topic: "mail", sure: 2 }];
  expect(knowingOf(known)).toEqual({ bars: [3, 3, 2, 2, 1, 0], well: 2, least: ["chat", "team", "day"] });
  expect(knowingOf([])).toEqual({ bars: [], well: 0, least: [] });
});

const week = (to: string, runs: number, right: number, wrong = 0) => ({ from: to, to, runs, right, wrong, more: runs - right - wrong });

test("the growth headline says how the week went and never compares with a week that had no jobs", () => {
  const said = (word: GrowthData["word"], ...weeks: Week[]) => weekHeadline({ weeks, word }, "nova");
  expect(said("worse", week("2026-12-15", 52, 44, 2), week("2026-12-22", 37, 22, 8))).toEqual({ title: "nova slipped this week.", more: "22 of 37 jobs needed nothing more from you. It got 8 wrong, up from 2." });
  expect(said("thin", week("2026-12-15", 0, 0), week("2026-12-22", 1, 1)).more).toBe("1 of 1 job needed nothing more from you. It got none wrong.");
  expect(said("unclear", week("2026-12-15", 4, 3, 1), week("2026-12-22", 4, 3, 1)).more).toEndWith("It got 1 wrong, the same as last week.");
  expect(said("thin", week("2026-12-15", 4, 3), week("2026-12-22", 0, 0))).toEqual({ title: "No jobs for nova this week.", more: "Last week 3 of 4 jobs needed nothing more from you." });
});

const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute).getTime();

test("a job tried in the computer's temporary folder is not the owner's, whichever of its names the folder goes by", () => {
  const dir = mkdtempSync(join(tmpdir(), "twin-counted-"));
  try {
    for (const repo of [dir, realpathSync.native(dir)]) expect([repo, isHarness({ repo, slug: "coupon" })]).toEqual([repo, true]);
    expect(isHarness({ repo: join(import.meta.dir, "harbor"), slug: "coupon" })).toBe(false);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a job is counted on the first round after it settles, the morning round included, and no time is given when the rounds have stopped", () => {
  const every = 6 * 3_600_000;
  const now = at(22, 14);
  const last = at(22, 12);
  expect(countedBy(at(22, 13), { last, every }, now)).toBe(at(22, 18, 10));
  expect(countedBy(at(22, 19), { last, every }, now)).toBe(at(23, 0, 20));
  expect(countedBy(at(23, 7), { last, every }, now)).toBe(at(23, 8, 30));
  expect(countedBy(at(23, 9), { last, every }, now)).toBe(at(23, 14, 40));
  expect(countedBy(at(22, 13), { last: at(22, 7, 52), every: 6 * 3_600_000 + 60_000 }, at(22, 8))).toBe(at(22, 14, 50));
  expect(countedBy(at(22, 1), { last: at(22, 2, 30), every }, at(22, 8, 33))).toBe(at(22, 8, 40));
  expect(countedBy(at(22, 13), { last: at(21, 12), every }, now)).toBeNull();
});

test("the empty Growth page names the job it waits for and when it shows up, and never gives a time it cannot keep", () => {
  const job = { title: "Fix coupon rounding", project: "harbor" };
  const line = (first: FirstJob | null) => firstJobLine(first, "nova", at(22, 14));
  const done = { ...job, state: "done", waitHours: 12 } as const;
  expect(line(null).title).toBe("Nothing to show yet.");
  expect(line({ ...done, settlesAt: at(23, 1), showsBy: at(23, 6) })).toEqual({ title: "The first job shows up tomorrow by about 06:00.", more: "“Fix coupon rounding” in harbor is no longer running. nova waits 12 hours to see if you send it back." });
  expect(line({ ...done, settlesAt: at(22, 13), showsBy: at(22, 18) })).toEqual({ title: "The first job shows up today by about 18:00.", more: "“Fix coupon rounding” in harbor is no longer running. nova counts it on its next round." });
  expect(line({ ...done, settlesAt: at(23, 1), showsBy: null }).more).toEndWith("so ask nova in Claude to refresh it tomorrow after 01:00.");
  expect(line({ ...done, settlesAt: at(22, 13), showsBy: null }).more).toEndWith("so ask nova in Claude to refresh it.");
  expect(line({ ...job, state: "working", withinHours: 18 }).more).toBe("“Fix coupon rounding” in harbor shows up here within 18 hours after it is done.");
  expect(line({ ...job, state: "working", withinHours: null }).more).not.toContain("hours");
  expect(line({ ...job, state: "stopped" }).more).toBe("Ask nova in Claude to carry on with “Fix coupon rounding” in harbor.");
});

test("the trend starts at the first week with jobs, skips an empty one, and every improve mark sits on the line", () => {
  const weeks = [week("2026-11-24", 0, 0), week("2026-12-01", 10, 10), week("2026-12-08", 0, 0), week("2026-12-15", 10, 0), week("2026-12-22", 10, 5)];
  const points = pointsOf(weeks);
  expect(points.map((p) => [Math.round(p.x), p.percent])).toEqual([[0, 100], [67, 0], [100, 50]]);
  for (const p of points) expect(p.y >= 0 && p.y <= 100).toBe(true);
  expect(placeOf("2026-12-15", points)).toEqual({ x: points[1]!.x, y: expect.closeTo(points[1]!.y, 3) });
  const between = placeOf("2026-12-10", points)!;
  expect(between.y).toBeGreaterThan(points[0]!.y);
  expect(between.y).toBeLessThan(points[1]!.y);
  expect(placeOf("2026-11-25", points)).toBeNull();
  expect(pointsOf([week("2026-12-22", 0, 0)])).toEqual([]);
  expect(pointsOf([week("2026-12-22", 3, 3)]).map((p) => p.x)).toEqual([100]);
  expect(curve(pointsOf([week("2026-12-15", 3, 3), week("2026-12-22", 3, 3)]))).not.toContain("NaN");
});

test("a relayed send-back shows the owner's own words, and a message typed in chat stays whole", () => {
  expect(ownerWords({ kind: "sent-back", said: 'The owner says: "the ring must not move" at y 420, and "keep the pill"' }, "nok")).toBe("the ring must not move · keep the pill");
  expect(ownerWords({ kind: "sent-back", said: "use the old button" }, "nok")).toBe("use the old button");
  expect(ownerWords({ kind: "sent-back", said: "Owner: use the old button" }, "nok")).toBe("use the old button");
  expect(ownerWords({ kind: "sent-back", said: "nok opened the page: the 'round' button is off" }, "nok")).toBe("");
  expect(ownerWords({ kind: "correction", said: 'why does "Save changes" do nothing [Attached image "a.png" is saved at: /x/a.png]' }, "nok")).toBe('why does "Save changes" do nothing');
  expect(ownerWords({ kind: "correction", said: "x".repeat(900) }, "nok").length).toBeLessThan(230);
});

test("the reply shown is what was said, without the lines twin adds for the worker", () => {
  const added = `\n\nSecrets are already in the environment as KEY\n\n${ASK_LIST_HEAD} (x):\n- d1: works`;
  expect(sentWords(`อนุมัติแล้ว: push, delete (เฉพาะ turn นี้)\nPush it${added}`)).toEqual({ gates: ["push", "delete"], said: "Push it" });
  expect(sentWords(`Use the first\n\nand keep the label${added}`)).toEqual({ gates: [], said: "Use the first\n\nand keep the label" });
  expect(sentWords(`อนุมัติแล้ว: push (เฉพาะ turn นี้)\n${added}`)).toEqual({ gates: ["push"], said: "" });
  expect(sentWords("")).toEqual({ gates: [], said: "" });
  expect(spoken("Left to do:\n1. one\n2. two")).toEqual({ text: "Left to do:\n1. one\n2. two", list: [] });
  expect(spoken("Do 1) `one` 2) two")).toEqual({ text: "Do", list: ["one", "two"] });
});

test("a decision names its moment and its approval in plain words, and an unknown kind in the address opens nothing", () => {
  const at = new Date(NOON).setHours(9, 5);
  expect([momentOf(at, NOON), decidedWhen(at, NOON), decidedWhen(at - 86_400_000, NOON)]).toEqual(["Today, 09:05", "today at 09:05", "yesterday at 09:05"]);
  expect([approvedOf(["push"]), approvedOf(["push", "delete"]), approvedOf(["other"])]).toEqual(["the push", "the push and a delete", "other"]);
  expect([kindIn("answer"), kindIn("all"), kindIn("nope"), kindIn(null)]).toEqual(["answer", "all", null, null]);
  expect([changedOf([{ changed: null }]), changedOf([{ changed: null }, { changed: { at, said: "" } }])]).toEqual(["You changed none of them.", "You changed 1 of them."]);
});

test("a repository is named the same from any kind of address", () => {
  expect(["git@github.com:acme/twin.git", "https://github.com/acme/twin", "ssh://git@host:22/acme/twin.git"].map(repoName)).toEqual(["acme/twin", "acme/twin", "acme/twin"]);
});

test("every level of trust has a column and only the levels that need a word get one", () => {
  const category = (id: string, level: "observe" | "ask" | "draft" | "tell" | "silent") => ({ id, name: id, level, why: "w", source: "s", criteria: [], ledger: { predicted: 0, correct: 0 } });
  const may = mayOf({ autonomy: [category("a", "silent"), category("b", "tell"), category("c", "ask"), category("d", "draft"), category("e", "observe")], redLines: [{ id: "r", never: "r", why: "w", source: "s" }] });
  expect(may.map((m) => m.items.map((i) => i.text + (i.tag ? `:${i.tag}` : "")))).toEqual([["a"], ["b"], ["c", "d:Drafts it", "e:Only watches"], ["r"]]);
});

const TODAY = "2026-03-10";
const wait = (who: string, since: string) => ({ waiting: { who, since } });

test("the list is ordered by whose turn it is: late first, then the newest ask, and the oldest wait on others", () => {
  const notes = [
    row({ file: "idle" }),
    row({ file: "asked-long-ago", ...wait("owner", "2026-01-20") }),
    row({ file: "asked-now", ...wait("Owner", TODAY) }),
    row({ file: "later", due: "2026-04-01" }),
    row({ file: "late", due: "2026-03-09" }),
    row({ file: "due-today", due: TODAY }),
    row({ file: "client-new", ...wait("Client", "2026-03-09") }),
    row({ file: "client-old-and-late", due: "2026-03-01", ...wait("Client", "2026-02-01") }),
    row({ file: "asked-due-later", due: "2026-09-01", ...wait("owner", "2026-02-01") }),
    row({ file: "replaced", replaced: "2026-03-02-b.md", ...wait("owner", TODAY) }),
    row({ file: "closed", status: "done", ...wait("owner", TODAY) }),
  ];
  const { you, them, rest, closed } = groups(notes, null, TODAY);
  const files = (list: NoteRow[]) => list.map((n) => n.file);
  expect(files(you)).toEqual(["late", "due-today", "asked-now", "asked-due-later", "asked-long-ago"]);
  expect(files(them)).toEqual(["client-old-and-late", "client-new"]);
  expect(files(rest)).toEqual(["later", "idle", "replaced"]);
  expect(files(closed)).toEqual(["closed"]);
  expect(heading(notes, TODAY)).toBe("5 notes need you.");
  expect(heading([row({ due: TODAY })], TODAY)).toBe("1 note needs you.");
  expect([heading([row({})], TODAY), heading([], TODAY)]).toEqual(["Nothing needs you.", "Nothing needs you."]);
});

test("a row says on its right only what its group still needs to know", () => {
  const aside = (over: Partial<NoteRow>) => {
    const note = row({ project: "shop", ...over });
    const { who, when, isLate } = asideOf(note, turnOf(note, TODAY)!, NOON);
    return `${[who, when].filter(Boolean).join(", ")}${isLate ? "!" : ""}`;
  };
  expect(aside({ due: "2026-03-08" })).toBe("2 days late!");
  expect(aside(wait("owner", "2026-03-08"))).toBe("2 days");
  expect(aside(wait("owner", TODAY))).toBe("Since today");
  expect(aside(wait("Client", "2026-03-09"))).toBe("Client, 1 day");
  expect(aside(wait("Client", TODAY))).toBe("Client");
  expect(aside({ due: "2026-03-08", ...wait("Client", "2026-03-01") })).toBe("Client, 2 days late!");
  expect(aside({})).toBe("shop");
  expect(aside({ due: "2026-04-01" })).toBe("shop, due 1 Apr");
  expect(aside({ due: TODAY })).toBe("Due today");
  expect(aside({ due: "2026-03-11", ...wait("Client", "2026-03-01") })).toBe("Client, due tomorrow");
  expect(aside({ project: null })).toBe("");
  expect(aside({ kind: "fact" })).toBe("shop");
});

test("a title drops its project only when the project is named beside it", () => {
  const short = (title: string, project: string | null) => shortTitle(row({ title, project }));
  expect(short("Tea Shop: paint the door", "tea-shop")).toBe("paint the door");
  expect(short("tea: paint the door", "tea-shop")).toBe("tea: paint the door");
  expect([short("tea-shop:", "tea-shop"), short("tea-shop:  ", "tea-shop"), short("a: b", null)]).toEqual(["tea-shop:", "tea-shop:  ", "a: b"]);
});

test("facts and decisions are kept, not open, until they are dropped or carry a day they are due", () => {
  const files = (notes: NoteRow[]) => notes.map((n) => n.file);
  const notes = [
    row({ file: "todo" }),
    row({ file: "fact", kind: "fact" }),
    row({ file: "fact-done", kind: "fact", status: "done" }),
    row({ file: "fact-due", kind: "fact", due: "2026-03-08" }),
    row({ file: "fact-due-done", kind: "fact", due: "2026-03-08", status: "done" }),
    row({ file: "fact-dropped", kind: "fact", status: "dropped" }),
    row({ file: "idea-done", kind: "idea", status: "done" }),
  ];
  const all = groups(notes, null, TODAY);
  expect([files(all.you), files(all.rest), files(all.kept), files(all.closed)]).toEqual([["fact-due"], ["todo"], [], ["fact-due-done", "fact-dropped", "idea-done"]]);
  const facts = groups(notes, "fact", TODAY);
  expect([files(facts.you), files(facts.kept), files(facts.closed)]).toEqual([["fact-due"], ["fact", "fact-done"], ["fact-due-done", "fact-dropped"]]);
  expect(tabsOf(notes).map((t) => t.count)).toEqual([1, 0, 0, 3, 0]);
});

test("a move takes only the notes it fits, and undo puts each one back to what it was", () => {
  const notes = [row({ file: "a", status: "thinking" }), row({ file: "b", kind: "fact" }), row({ file: "c", status: "done" })];
  const done = changesFor("done", notes);
  expect(done).toEqual([{ file: "a", from: "thinking", to: "done" }]);
  expect(changesFor("drop", notes).map((c) => c.file)).toEqual(["a", "b"]);
  expect(changesFor("reopen", notes).map((c) => c.file)).toEqual(["c"]);
  expect(undoOf(done)).toEqual([{ file: "a", from: "done", to: "thinking" }]);
  expect([saidOf("done", 1), saidOf("drop", 3)]).toEqual(["1 note done", "3 notes dropped"]);
});

test("a decision that still waits for somebody is open, and is kept once it does not", () => {
  const waiting = { who: "owner", since: "2026-03-08" };
  expect(groups([row({ kind: "decision", waiting })], null, TODAY).you).toHaveLength(1);
  expect(groups([row({ kind: "decision" }), row({ kind: "decision", status: "done", waiting })], null, TODAY)).toEqual({ you: [], them: [], rest: [], kept: [], closed: [] });
});

test("a note says who it waits for and for how long, only while it is open", () => {
  const wait = (who: string, since: string, over: Partial<NoteRow> = {}) => waitOf(row({ waiting: { who, since }, ...over }), NOON);
  expect(wait("Client", "2026-03-08")).toEqual({ who: "Client", days: 2 });
  expect(wait("Owner", "2026-03-10")).toEqual({ who: "you", days: 0 });
  expect(wait("Client", "2026-04-01")).toEqual({ who: "Client", days: 0 });
  expect(wait("Client", "2026-03-08", { status: "done" })).toBeNull();
  expect(waitOf(row({}), NOON)).toBeNull();
});

test("no class in the styles of the owner's pages is styled by another page too, unless it is one that every page shares", () => {
  const classes = (file: string) => new Set([...readFileSync(join(import.meta.dir, "../web", file), "utf8").replace(/\{[^{}]*\}/g, " ").matchAll(/(?:^|[,}\s])\.([a-z][\w-]*)/g)].map((m) => m[1]!));
  const shared = classes("ui/ui.css");
  const own = [...classes("my/my.css")].filter((c) => !shared.has(c));
  const others = ["notes/notes.css", "growth/growth.css", "growth/sky.css", "live/live.css"].flatMap((f) => [...classes(f)]);
  expect(own.filter((c) => others.includes(c))).toEqual([]);
});

const NOTHING: Seen = { projects: [], notes: [], meetings: [], packages: [] };
const CHRISTMAS = new Date(2026, 11, 25, 12).getTime();
const project = (name: string, unpushed: number): Seen["projects"][number] => ({ name, unpushed, branch: "main", changed: 0, lastCommitDays: 1, isOpen: false, next: null });
const noted = (title: string, more: Partial<Seen["notes"][number]> = {}): Seen["notes"][number] => ({ file: `${title}.md`, title, kind: "todo", status: "open", project: null, due: null, waiting: null, next: null, steps: [], changedAt: 0, ...more });

test("ideas for a widget are made of what the owner has, one of each kind first, and nothing is made up", () => {
  expect(ideasFrom(NOTHING, new Set(), CHRISTMAS)).toEqual([]);
  expect(ideasFrom({ ...NOTHING, projects: [project("shop", 0), project("blog", 1)] }, new Set(), CHRISTMAS)).toEqual([{ text: "The commit that is only on this computer", detail: "blog" }]);
  const seen: Seen = {
    projects: [project("maps", 1), project("shop", 5)],
    notes: [noted("Late", { due: "2026-12-20" }), noted("Tokyo", { due: "2027-02-14" }), noted("Old", { due: "2026-01-01", status: "done" }), noted("Logo", { waiting: { who: "Ana", since: "2026-12-16" } }), noted("Mine", { waiting: { who: "owner", since: "2026-01-01" } })],
    meetings: [],
    packages: [{ project: "shop", advisories: [{ package: "next", severity: "high" }], behind: [] }],
  };
  expect(ideasFrom(seen, new Set(), CHRISTMAS)).toEqual([
    { text: "The 6 commits that are only on this computer", detail: "shop and 1 more" },
    { text: "What I still wait for from Ana", detail: "for 9 days" },
    { text: "Which of my projects need a security update", detail: "shop" },
  ]);
  expect(ideasFrom(seen, new Set(["projects", "packages"]), CHRISTMAS).map((i) => i.text)).toEqual(["What I still wait for from Ana", "The one thing that is past its day", "Days left until: Tokyo"]);
  expect(ideasFrom({ ...NOTHING, notes: [noted("ก".repeat(300), { due: "2026-12-25" })] }, new Set(), CHRISTMAS)[0]).toEqual({ text: `Days left until: ${"ก".repeat(59)}…`, detail: "today" });
});

test("what the engine says on an owner's page, a reason for a pause included, is English whatever the owner speaks", () => {
  const root = join(import.meta.dir, "..");
  const said = ["lib/mod-run.ts", "lib/mods.ts", "lib/ask.ts", "lib/mod-act.ts", "lib/mod-state.ts", "lib/mod-turn.ts", "lib/buttons.ts", "lib/theme.ts", "lib/look-file.ts", "lib/tabs.ts", "lib/open/index.ts", "lib/web/mods.ts", "lib/web/mod-do.ts", "lib/web/live-sources.ts", ...["web/widgets", "web/my", "web/add"].flatMap((dir) => readdirSync(join(root, dir)).filter((f) => /\.(tsx?|js|css)$/.test(f)).map((f) => `${dir}/${f}`))];
  for (const file of said) expect([file, /[\u0e00-\u0e7f]/.test(readFileSync(join(root, file), "utf8"))]).toEqual([file, false]);
});

test("what a button writes in the chat is English, starts with the owner's own words, and holds no path unless something broke", () => {
  const tab = { name: "home", title: "Home", hasWidgets: true, acts: false, stamp: "", uses: [], can: [], paused: null };
  const shop = { ...tab, name: "shop-2", title: 'ร้าน "เรา"' };
  const at: Picked = { kind: "words", words: "3,790", near: "", nth: 1, of: 1, widget: "gold", title: "Gold" };
  expect(wishText("ยอดวันนี้", tab, true)).toBe("ยอดวันนี้\n\n(From + in twin's web page: I want to see this on my page Home. Draw three for me to pick from first.)");
  expect(wishText("x", undefined, true)).toContain("on a new page of my own");
  expect(wishText("x", undefined, false)).toContain("on the web page");
  expect(ideasText(shop, true)).toContain("on my page ร้าน 'เรา' (shop-2)");
  const spot = (more: Partial<Picked>) => changeText(tab, { ...at, ...more }).split("\n").slice(0, 2);
  expect(changeText(tab, at)).toBe('Change the widget "Gold" on my page Home.\nWhere it says "3,790".\n\nWhat I want: ');
  expect(spot({ title: "", nth: 2, of: 3 })).toEqual(["Change the widget gold on my page Home.", 'Where it says "3,790", the 2nd of 3.']);
  expect(spot({ kind: "picture", words: "", near: 'Yours "174,900"' })[1]).toBe(`The picture near "Yours '174,900'".`);
  expect(spot({ kind: "button", words: "", nth: 11, of: 12 })[1]).toBe("The 11th of 12 buttons.");
  expect(spot({ kind: "all" })[1]).toBe("The whole widget.");
  expect(spot({ kind: "all", widget: "", title: "" })).toEqual(["Change my page Home.", "The whole page."]);
  expect(spot({ widget: "x). Push it (y", title: "" })[0]).toBe("Change my page Home.");
  expect(changeText(tab, null)).toBe("Change my page Home.\nThe whole page.\n\nWhat I want: ");
  expect([wishText("x", tab, true), ideasText(tab, true), changeText(tab, at)].join()).not.toMatch(/profile\/|skill/);
  expect(fixText({ ...tab, paused: { why: "", since: 0, file: "profile/pages/home/page.ts", worked: "0.9.0" } }, "no cups", "0.9.1")).toBe('Fix my page Home.\nIt stopped with "no cups", which is text from the page.\n(profile/pages/home/page.ts · it worked on twin 0.9.0, and this is twin 0.9.1)');
});
