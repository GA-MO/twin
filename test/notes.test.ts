import { afterAll, expect, test } from "bun:test";
import { mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox } from "./harness.ts";

const sb = sandbox("twin-notes-");
afterAll(() => sb.remove());

test("a note's attachments live in the folder named after it, and a folder with no note of that name reaches the brief", () => {
  sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded: null }));
  sb.write("notes/2026-11-01-qa.md", "---\nkind: todo\n---\n# QA รอบสอง\n");
  sb.write("notes/2026-11-01-qa/shot.png", "png");
  sb.write("notes/2026-11-02-loose-shots/a.png", "png");
  mkdirSync(join(sb.repo, "notes/.cache"), { recursive: true });
  writeFileSync(join(sb.repo, "notes/2026-11-03-plain.md"), "---\nkind: fact\n---\n# plain\n");
  expect(sb.twin(["sync", "notes"]).out).toContain("notes: ok");
  const titles: string[] = JSON.parse(readFileSync(join(sb.repo, "state/brief/notes.json"), "utf8")).items.map((i: { title: string }) => i.title);
  expect(titles).toContain("ไฟล์แนบ notes/2026-11-02-loose-shots/ ไม่มีโน้ตชื่อเดียวกัน: เขียน notes/2026-11-02-loose-shots.md หรือย้ายไปโฟลเดอร์ของโน้ตที่ใช้");
  expect(titles.filter((t) => t.startsWith("ไฟล์แนบ"))).toHaveLength(1);
  expect(titles).toContain("todo: QA รอบสอง (notes/2026-11-01-qa.md)");
});

test("closing a run writes the note for an evidence folder it used that has no note yet, listing every run that named it, and leaves folders only open runs use", () => {
  const runJson = (id: string, slug: string, startedAt: string) =>
    JSON.stringify({ id, project: "shop", repo: "/work/shop", slug, worktree: "/work/shop/.claude/worktrees/nok-x", branch: `nok/${slug}`, base: "origin/develop", session: "s", port: 4101, startedAt, kind: "ui" });
  sb.write("notes/2026-11-05-shop-qa/round1/a.png", "png");
  sb.write("notes/2026-11-05-shop-qa/b.mp4", "mp4");
  sb.write("notes/2026-11-05-wip/a.png", "png");
  sb.write("notes/2026-11-06-QA_รอบ2/a.png", "png");
  sb.write("notes/2026-11-05-shop-bugs.md", "---\nkind: todo\n---\n# bugs\nภาพอยู่ที่ notes/2026-11-05-shop-qa/round1/\n");
  sb.write("runs/1105-0900-shop-qa-fixes/run.json", runJson("1105-0900-shop-qa-fixes", "qa-fixes", "2026-11-05T02:00:00.000Z"));
  sb.write("runs/1105-0900-shop-qa-fixes/turn-1/prompt.md", `ชนิด: bug\nเก็บภาพที่ ${join(sb.repo, "notes/2026-11-05-shop-qa")}/round1/ และ notes/2026-11-06-QA_รอบ2/`);
  sb.write("runs/1105-0900-shop-qa-fixes/closed.md", "closed\n");
  sb.write("runs/1105-1000-shop-retest/run.json", runJson("1105-1000-shop-retest", "retest", "2026-11-05T03:00:00.000Z"));
  sb.write("runs/1105-1000-shop-retest/turn-1/prompt.md", "ชนิด: ui");
  sb.write("runs/1105-1000-shop-retest/queue/1.json", JSON.stringify({ message: "ดู notes/2026-11-05-shop-qa/b.mp4 ด้วย", approve: [] }));
  sb.write("runs/1105-1100-shop-wip/run.json", runJson("1105-1100-shop-wip", "wip", "2026-11-05T04:00:00.000Z"));
  sb.write("runs/1105-1100-shop-wip/turn-1/prompt.md", "เก็บที่ notes/2026-11-05-wip/");
  const adopt = (dry: boolean) => Bun.spawnSync([process.execPath, "-e", `import { adoptAttachments } from "./lib/dispatch.ts"; console.log(JSON.stringify(adoptAttachments(${dry})));`], { cwd: sb.repo, env: { ...process.env } });
  expect(JSON.parse(adopt(true).stdout.toString())).toEqual(["2026-11-05-shop-qa", "2026-11-06-QA_รอบ2"]);
  expect(() => readFileSync(join(sb.repo, "notes/2026-11-05-shop-qa.md"), "utf8")).toThrow();
  sb.write("notes/2026-11-06-QA_รอบ2.md", "---\nkind: fact\n---\n# written meanwhile\n");
  expect(JSON.parse(adopt(false).stdout.toString())).toEqual(["2026-11-05-shop-qa"]);
  expect(readFileSync(join(sb.repo, "notes/2026-11-05-shop-qa.md"), "utf8")).toBe(
    [
      "---",
      "kind: fact",
      "status: done",
      "project: shop",
      "---",
      "# ไฟล์แนบจากงาน shop: qa-fixes, retest",
      "",
      "2 ไฟล์ใน notes/2026-11-05-shop-qa/ ที่งานเหล่านี้ใช้ โน้ตนี้เขียนตอนปิดงาน เพราะโฟลเดอร์ยังไม่มีโน้ตชื่อเดียวกัน",
      "",
      "งานที่อ้างถึง:",
      "- 1105-0900-shop-qa-fixes · ui · ปิดแล้ว",
      "- 1105-1000-shop-retest · ui · ยังเปิด",
      "",
      "โน้ตที่อ้างถึง:",
      "- notes/2026-11-05-shop-bugs.md",
      "",
    ].join("\n"),
  );
  expect(JSON.parse(adopt(false).stdout.toString())).toEqual([]);
  expect(sb.twin(["sync", "notes"]).out).toContain("notes: ok");
  const titles: string[] = JSON.parse(readFileSync(join(sb.repo, "state/brief/notes.json"), "utf8")).items.map((i: { title: string }) => i.title);
  expect(titles.some((t) => t.includes("notes/2026-11-05-shop-qa/"))).toBe(false);
  expect(titles.some((t) => t.includes("notes/2026-11-05-wip/"))).toBe(true);
});

test("a note written wrong is handed back to the agent that wrote it, however it was written, and an old or good one is not", () => {
  const good = "---\nkind: todo\nstatus: open\nwaiting: Client, 2026-11-04\n---\n# Bill\n\n## Steps\n- [x] Sent\n- [ ] Paid\n";
  const bad = good.replace("Client, 2026-11-04", "Client");
  const check = (tool_input: object) => sb.twin(["note-check"], JSON.stringify({ tool_name: "x", tool_input }));
  const file = sb.write("notes/2026-11-07-bill.md", bad);
  for (const input of [{ file_path: file }, { command: "cat >> notes/2026-11-07-bill.md <<'E'\nE" }, { command: "cd notes && python3 fix.py" }]) {
    const said = check(input);
    expect(said.code).toBe(0);
    const { decision, reason } = JSON.parse(said.out);
    expect(decision).toBe("block");
    expect(reason).toContain("notes/2026-11-07-bill.md\n- waiting:");
  }
  expect(check({ command: "ls" }).out).toBe("");
  expect(check({ file_path: join(sb.repo, "docs/design.md") }).out).toBe("");
  sb.twin(["sync", "notes"]);
  const brief = readFileSync(join(sb.repo, "state/brief/notes.json"), "utf8");
  expect(brief).toContain("โน้ตรูปแบบผิด notes/2026-11-07-bill.md: waiting:");
  expect(brief).toContain("todo: Bill (notes/2026-11-07-bill.md)");
  utimesSync(file, 1, 1);
  expect(check({ file_path: file }).out).toBe("");
  sb.write("notes/2026-11-07-bill.md", good);
  expect(check({ file_path: file }).out).toBe("");
  sb.write("notes/2026-11-07-bill.md", good.replace("- [x] Sent", "sent").replace("- [ ] Paid", "paid"));
  sb.twin(["sync", "notes"]);
  expect(readFileSync(join(sb.repo, "state/brief/notes.json"), "utf8")).toContain("## Steps ไม่มีขั้นตอน");
});

test("a picture an option names is looked for by its exact name in the note's own folder, for as long as the choice is open", () => {
  for (const f of ["2026-11-08-door/blue.png", "2026-11-08-door/old/red.png", "2026-11-08-door/.hid.png", "2026-11-09-else/else.png"]) sb.write(`notes/${f}`, "x");
  const wrong = (picture: string, more = "") => {
    sb.write("notes/2026-11-08-door.md", `---\nkind: decision\n---\n# Door\n\n## Options\n- [ ] A · ${picture}\n${more}`);
    return sb.twin(["note-check"], JSON.stringify({ tool_input: { file_path: join(sb.repo, "notes/2026-11-08-door.md") } })).out.includes("2026-11-08-door.md");
  };
  for (const picture of ["blue.png", "./blue.png", "old/red.png", "notes/2026-11-08-door/blue.png"]) expect([picture, wrong(picture)]).toEqual([picture, false]);
  for (const picture of ["Blue.PNG", ".hid.png", "../2026-11-09-else/else.png", "gone.png"]) expect([picture, wrong(picture)]).toEqual([picture, true]);
  expect(wrong("gone.png", "- [x] B\n")).toBe(false);
});

test("an owner who writes English reads the notes section and what is wrong with a note in English", () => {
  const en = sandbox("twin-notes-en-");
  try {
    en.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded: null }));
    en.write("notes/2026-11-01-qa.md", "---\nkind: idea\n---\n# A quiet hour\n");
    en.write("notes/2026-11-02-loose/a.png", "png");
    en.write("notes/2026-11-03-bad.md", "no frontmatter\n");
    for (const n of [1, 2, 3, 4, 5]) en.write(`notes/2026-11-0${n}-feedback.md`, "---\nkind: feedback\n---\n# Too long\n");
    expect(en.twin(["sync", "notes"], "", { TWIN_LANG: "en" }).out).toContain("notes: ok");
    const fragment: { title: string; body: string; items: { title: string }[] } = JSON.parse(readFileSync(join(en.repo, "state/brief/notes.json"), "utf8"));
    expect(JSON.stringify(fragment) + readFileSync(join(en.repo, "state/notes/index.md"), "utf8")).not.toMatch(/\p{Script=Thai}/u);
    expect(fragment.body).toContain("- todo 0 · ideas 1 · meeting actions 0 · feedback 5 · ⚠ badly formed 1");
    const titles = fragment.items.map((i) => i.title);
    expect(titles).toContain('5 feedback notes for nok: type "improve"');
    expect(titles).toContain("idea: A quiet hour (notes/2026-11-01-qa.md)");
    expect(titles).toContain("attachments in notes/2026-11-02-loose/ have no note of that name: write notes/2026-11-02-loose.md or move them to the folder of the note that uses them");
  } finally {
    en.remove();
  }
});
