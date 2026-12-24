import { afterAll, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GIT_ID, sandbox } from "./harness.ts";

const sb = sandbox("twin-reflect-");
afterAll(() => sb.remove());

const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
const date = (days: number) => ago(days).slice(0, 10);

const miss = (key: string, days: number, said: string, project: string | null = "shop") => ({ key, kind: project ? "sent-back" : "correction", at: ago(days), project, said, context: "brief" });

function fakeClaude(answer: unknown, naming: unknown = { names: [], changes: [] }) {
  const calls = join(sb.work, "claude-calls.log");
  const says = (body: unknown) => `printf '%s' '${JSON.stringify({ is_error: false, structured_output: body })}'`;
  writeFileSync(
    join(sb.bin, "claude"),
    `#!/bin/sh
cat > ${JSON.stringify(join(sb.work, "asked.txt"))}
if grep -q '^## To name' ${JSON.stringify(join(sb.work, "asked.txt"))}; then
  mv ${JSON.stringify(join(sb.work, "asked.txt"))} ${JSON.stringify(join(sb.work, "naming.txt"))}
  echo call >> ${JSON.stringify(join(sb.work, "naming-calls.log"))}
  ${says(naming)}
  exit
fi
mv ${JSON.stringify(join(sb.work, "asked.txt"))} ${JSON.stringify(join(sb.work, "prompt.txt"))}
echo call >> ${JSON.stringify(calls)}
${says(answer)}
`,
    { mode: 0o755 },
  );
  return () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n").length : 0);
}

test("a rule changed before reflect has misses from the 14 days ahead of the change is not called still broken", () => {
  sb.write("state/reflect/tags.jsonl", "");
  sb.write("state/reflect/proposals.json", "{}");
  sb.write("state/audit/misses.json", JSON.stringify([miss("e/turn-2", 5, "ปุ่มยังเพี้ยน"), miss("f/turn-2", 3, "ยังไม่เปิดดู")]));
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: true }, collectors: {}, radar: null, onboarded: null }));
  sb.write("profile/rules.json", JSON.stringify({ rules: [{ id: "check-ui", layer: "decisions", rule: "r", why: "w", source: "s", status: "stated", confirmed: date(15) }] }));
  fakeClaude({ tags: [{ key: "e/turn-2", rule: "check-ui", cause: "c", agentFault: true }, { key: "f/turn-2", rule: "check-ui", cause: "c", agentFault: true }], proposals: [] });
  expect(sb.twin(["sync", "reflect"]).err).toBe("");
  const index = readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8");
  expect(index).toContain("## rule ที่แก้แล้วยังพลาด\n- ไม่มี");
  expect(index).toContain("- check-ui: 2");
  rmSync(join(sb.repo, "state/reflect"), { recursive: true });
  rmSync(join(sb.work, "claude-calls.log"), { force: true });
});

test("reflect tags each miss with the rule it broke, drafts a change only for a cause shared by two or more of the agent's own misses, never calls the model again without a new miss, and names a rule still broken after it was changed", () => {
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: true }, collectors: {}, radar: null, onboarded: null }));
  sb.write(
    "profile/rules.json",
    JSON.stringify({ rules: [{ id: "check-ui", layer: "decisions", rule: "ตรวจ UI บนหน้าจริงก่อนส่ง", why: "w", source: "s", status: "stated", confirmed: date(15) }, { id: "each-ask", layer: "decisions", rule: "ตรวจทีละข้อ", why: "w", source: "s", status: "stated", enforced_by: "ledgerAsks" }] }),
  );
  sb.write(
    "state/audit/misses.json",
    JSON.stringify([miss("a/turn-2", 10, "ปุ่มยังเพี้ยน"), miss("b/turn-3", 4, "ไม่ได้เปิดดูเลยเหรอ"), miss("c/turn-2", 3, "เปลี่ยนใจ ขอสีเขียว"), miss("correction/x", 2, "เดาอีกแล้ว", null), miss("skipped/turn-2", 1, "ลืมอีกแล้ว"), { key: "broken" }]),
  );
  sb.write("state/reflect/tags.jsonl", JSON.stringify({ key: "old/turn-2", at: ago(40), project: "shop", rule: null, cause: "old", agentFault: false }) + "\n");
  const calls = fakeClaude({
    tags: [
      { key: "a/turn-2", rule: "check-ui", cause: "ui-not-checked", agentFault: true },
      { key: "b/turn-3", rule: "check-ui", cause: "ui-not-checked", agentFault: true },
      { key: "c/turn-2", rule: null, cause: "taste", agentFault: false },
      { key: "correction/x", rule: "made-up-rule", cause: "guessed", agentFault: true },
      { key: "correction/x", rule: null, cause: "guessed-again", agentFault: true },
      { key: "not-a-miss", rule: null, cause: "x", agentFault: true },
    ],
    proposals: [
      { title: "ส่ง UI โดยไม่เปิดดู", keys: ["a/turn-2", "b/turn-3", "b/turn-3"], rule: "check-ui", route: "contract", level: "check", check: "ledgerAsks ส่ง check turn เมื่อแถว UI ไม่มีภาพ ลองกับ a/turn-2 แล้ว fail", change: "บังคับภาพหน้าจริงในรายงาน", plain: "You see the page first" },
      { title: "เดา", keys: ["correction/x"], rule: null, route: "rule", level: "prose", check: "-", change: "ห้ามเดา", plain: "No guesses" },
      { title: "สีไม่ถูกใจ", keys: ["c/turn-2", "a/turn-2"], rule: null, route: "mode", level: "prose", check: "รสนิยม", change: "ชอบสีเขียว", plain: "Green" },
    ],
  });

  expect(sb.twin(["sync", "reflect"]).err).toBe("");
  expect(calls()).toBe(1);
  expect(readFileSync(join(sb.work, "prompt.txt"), "utf8")).toContain("- check-ui: ตรวจ UI บนหน้าจริงก่อนส่ง (enforced by: none)\n- each-ask: ตรวจทีละข้อ (enforced by: ledgerAsks)");
  const index = readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8");
  expect(index).toContain("14 วัน: พลาด 5 ครั้ง (ส่งกลับแก้ 4 · ตำหนิในแชท 1) · nok ผิดเอง 3");
  expect(index).toContain("### ส่ง UI โดยไม่เปิดดู\n- 2 ครั้ง · แก้ที่ worker contract · rule check-ui\n- ระดับ: ตัวตรวจใน engine หรือ hook · ledgerAsks ส่ง check turn เมื่อแถว UI ไม่มีภาพ ลองกับ a/turn-2 แล้ว fail\n- เสนอ: บังคับภาพหน้าจริงในรายงาน");
  expect(index).not.toContain("### เดา");
  expect(index).not.toContain("### สีไม่ถูกใจ");
  expect(index).toContain("- check-ui (แก้หรือยืนยันล่าสุด " + date(15) + "): 14 วันก่อน 0 · 14 วันหลัง 2 · ย้ายขึ้นบันไดหรือถอด");
  expect(index).toContain("- check-ui: 2 · ไม่มีอะไรบังคับ: ย้ายขึ้นบันได ไม่ใช่เพิ่มคำ");
  expect(index).toMatch(/^- \(ไม่มี rule\) guessed-again: 1$/m);
  const tags = readFileSync(join(sb.repo, "state/reflect/tags.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
  expect(tags.map((t) => t.key)).toEqual(["old/turn-2", "a/turn-2", "b/turn-3", "c/turn-2", "correction/x", "skipped/turn-2"]);
  expect(tags.find((t) => t.key === "correction/x").rule).toBeNull();
  expect(tags.find((t) => t.key === "skipped/turn-2")).toMatchObject({ cause: "untagged", agentFault: false });

  const todo = sb.twin(["todo"]).out;
  expect(todo).toContain("nok เจอเรื่องที่พลาดซ้ำ 1 เรื่อง ร่างวิธีแก้ไว้แล้ว: ส่ง UI โดยไม่เปิดดู (state/reflect/)");
  expect(todo).toContain(`rule check-ui แก้หรือยืนยันล่าสุด ${date(15)} แล้วยังพลาด 2 ครั้ง (ก่อนแก้ 0)`);

  const stored = JSON.parse(readFileSync(join(sb.repo, "state/reflect/proposals.json"), "utf8"));
  writeFileSync(join(sb.repo, "state/reflect/proposals.json"), JSON.stringify({ ...stored, proposals: stored.proposals.map(({ level: _l, check: _c, ...p }: { level: string; check: string }) => p) }));
  expect(sb.twin(["sync", "reflect"]).err).toBe("");
  expect(calls()).toBe(1);
  expect(readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8")).toContain("- ระดับ: ยังไม่ระบุ (ร่างก่อนมีบันได)");
  expect(readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8")).toContain("(ไม่มีครั้งใหม่ ใช้ผลรอบก่อน)");
  expect(readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8")).toContain("### ส่ง UI โดยไม่เปิดดู");

  sb.git(sb.repo, "init", "-q");
  Bun.spawnSync(["git", "-C", sb.repo, "commit", "-q", "--allow-empty", "-m", "improve: check UI on the real page"], { env: { ...process.env, ...GIT_ID, HOME: sb.home, GIT_COMMITTER_DATE: new Date(Date.now() + 2000).toISOString() } });
  expect(sb.twin(["sync", "reflect"]).err).toBe("");
  expect(calls()).toBe(1);
  expect(readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8")).not.toContain("### ส่ง UI โดยไม่เปิดดู");
  expect(sb.twin(["todo"]).out).not.toContain("เจอเรื่องที่พลาดซ้ำ");

  sb.write("state/audit/misses.json", JSON.stringify([miss("a/turn-2", 10, "ปุ่มยังเพี้ยน"), miss("d/turn-2", 1, "ยังไม่ได้เปิดดูอีก")]));
  expect(sb.twin(["sync", "reflect"]).err).toBe("");
  expect(calls()).toBe(2);
  expect(readFileSync(join(sb.work, "prompt.txt"), "utf8")).toContain("earlier tag: rule check-ui, cause ui-not-checked");
  const kept = readFileSync(join(sb.repo, "state/reflect/tags.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l).key);
  expect(kept).toEqual(["old/turn-2", "a/turn-2", "d/turn-2"]);
});

test("each mistake gets a plain name once, with the owner's words kept for as long as the owner allows, and an improve is linked only to a mistake that came before it", () => {
  const box = sandbox("twin-lessons-");
  try {
    const profile = (claudeCode: boolean) => box.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: true }, collectors: {}, radar: null, onboarded: null, sources: { claudeCodeDir: join(box.home, ".claude/projects"), claudeCode, claudeAi: null, git: false } }));
    const commit = (subject: string, days: number) => {
      box.git(box.repo, "add", "-A");
      Bun.spawnSync(["git", "-C", box.repo, "commit", "-q", "--allow-empty", "-m", subject], { env: { ...process.env, ...GIT_ID, HOME: box.home, GIT_COMMITTER_DATE: ago(days) } });
      return Bun.spawnSync(["git", "-C", box.repo, "log", "-1", "--format=%h"]).stdout.toString().trim();
    };
    const stored = () => JSON.parse(readFileSync(join(box.repo, "state/reflect/lessons.json"), "utf8"));
    const tags = () => readFileSync(join(box.repo, "state/reflect/tags.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const asked = join(box.work, "naming.txt");
    const answers = (names: string[], changes: unknown[]) => {
      const body = JSON.stringify({ is_error: false, structured_output: { names: names.map((id) => ({ id, mistake: `Did ${id}`, short: id, habit: `Avoid ${id}` })), changes } });
      writeFileSync(join(box.bin, "claude"), `#!/bin/sh\ncat > ${JSON.stringify(asked)}\necho x >> ${JSON.stringify(`${asked}.log`)}\nprintf '%s' '${body}'\n`, { mode: 0o755 });
    };
    const calls = () => (existsSync(`${asked}.log`) ? readFileSync(`${asked}.log`, "utf8").trim().split("\n").length : 0);

    profile(true);
    const old = { key: "correction/old", at: ago(20), project: null, rule: null, cause: "no-look", agentFault: true };
    box.write("state/reflect/tags.jsonl", `${[old, { ...old, key: "s/turn-2", at: ago(13), cause: "wrong-tab" }, { ...old, key: "t/turn-2", cause: "taste", agentFault: false }].map((t) => JSON.stringify(t)).join("\n")}\n`);
    box.write("state/reflect/proposals.json", JSON.stringify({ at: ago(1), handled: null, basedOn: [], proposals: [] }));
    box.write("state/audit/misses.json", "[]");
    box.write("state/history/messages.jsonl", `${JSON.stringify({ at: old.at, source: "claude-code", where: "x", text: "did you even look" })}\n`);
    box.write("notes/2026-01-02-feedback-lines.md", "---\nkind: feedback\nstatus: open\n---\n# No lines\n\nthey look cheap\n");
    box.git(box.repo, "init", "-q", "-b", "work");
    commit("improve: before anything was said", 30);
    const linked = commit("improve: look at the page", 15);
    answers(["no-look", "note:2026-01-02-feedback-lines.md", "never-asked"], [{ commit: linked, did: "It looks first", causes: ["no-look", "wrong-tab", "made-up"] }]);

    expect(box.twin(["sync", "reflect"]).err).toBe("");
    const prompt = readFileSync(asked, "utf8");
    expect(prompt).toContain("- id: no-look\n  said: did you even look");
    expect(prompt).toContain("note:2026-01-02-feedback-lines.md\n  said: No lines\n  said: they look cheap");
    expect(prompt).not.toContain("- id: taste");
    expect(prompt).not.toContain("before anything was said");
    expect(stored().names.map((n: { id: string }) => n.id)).toEqual(["no-look", "note:2026-01-02-feedback-lines.md"]);
    expect(stored().changes).toEqual([{ commit: linked, at: expect.any(String), did: "It looks first", causes: ["no-look"] }]);
    expect(tags().find((t: { key: string }) => t.key === old.key).said).toBe("did you even look");

    answers(["wrong-tab"], []);
    expect(box.twin(["sync", "reflect"]).err).toBe("");
    expect(readFileSync(asked, "utf8")).not.toContain("- id: no-look\n  said");
    expect(stored().names).toHaveLength(3);
    expect(box.twin(["sync", "reflect"]).err).toBe("");
    expect(calls()).toBe(2);

    writeFileSync(join(box.bin, "claude"), "#!/bin/sh\necho no network >&2\nexit 1\n", { mode: 0o755 });
    commit("improve: one more", 0);
    expect(box.twin(["sync", "reflect"]).err).toBe("");
    expect(stored().names).toHaveLength(3);
    expect(readFileSync(join(box.repo, "state/reflect/index.md"), "utf8")).toContain("no network");

    profile(false);
    expect(box.twin(["sync", "reflect"]).err).toBe("");
    expect(tags().find((t: { key: string }) => t.key === old.key).said).toBe("");
  } finally {
    box.remove();
  }
}, 60_000);

test("an owner who writes English gets the reflect page in English, and the model is told to write in the owner's language", () => {
  rmSync(join(sb.repo, "state/reflect"), { recursive: true, force: true });
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: true }, collectors: {}, radar: null, onboarded: null }));
  sb.write("profile/rules.json", JSON.stringify({ rules: [{ id: "check-ui", layer: "decisions", rule: "Open the page before handing over", why: "w", source: "s", status: "stated", confirmed: date(15) }] }));
  sb.write("state/reflect/tags.jsonl", `${JSON.stringify({ key: "old/turn-2", at: ago(40), project: "shop", rule: null, cause: "old", agentFault: false, said: "old" })}\n`);
  sb.write("state/audit/misses.json", JSON.stringify([miss("a/turn-2", 5, "the button is still off"), miss("b/turn-2", 3, "you did not open it")]));
  fakeClaude({
    tags: [{ key: "a/turn-2", rule: "check-ui", cause: "ui-not-checked", agentFault: true }, { key: "b/turn-2", rule: "check-ui", cause: "ui-not-checked", agentFault: true }],
    proposals: [{ title: "UI sent without opening it", keys: ["a/turn-2", "b/turn-2"], rule: null, route: "project", level: "prose", check: "-", change: "Ask for a picture", plain: "You see the page first" }],
  });
  expect(sb.twin(["sync", "reflect"], "", { TWIN_LANG: "en" }).err).toBe("");
  const index = readFileSync(join(sb.repo, "state/reflect/index.md"), "utf8");
  const todo = sb.twin(["todo"], "", { TWIN_LANG: "en" }).out.split("\n").filter((l) => l.includes("state/reflect/") || l.includes("rule check-ui"));
  const asked = readFileSync(join(sb.work, "prompt.txt"), "utf8");
  expect([index, asked, ...todo].join("\n")).not.toMatch(/\p{Script=Thai}/u);
  expect(index).toContain("14 days: 2 misses (sent back 2 · corrected in chat 0) · nok's own fault 2 · grouped by claude -p sonnet");
  expect(index).toContain("### UI sent without opening it\n- 2 times · fix in the project's CLAUDE.md · new rule\n- level: prose (nothing enforces it)\n- proposal: Ask for a picture");
  expect(index).toContain(`- check-ui (last changed or confirmed ${date(15)}): 14 days before 0 · 14 days after 2 · move it up the ladder or drop it`);
  expect(todo.join("\n")).toContain('nok found 1 repeated mistake and drafted a fix: UI sent without opening it (state/reflect/) → type "improve"');
  expect(asked).toContain("- title: one line in the owner's language, naming the mistake pattern.");
  expect(asked).not.toContain("Thai");
});
