import { afterEach, beforeEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sandbox, type Sandbox } from "./harness.ts";

const today = new Date().toLocaleDateString("sv-SE");
const MODE = "profile/mode/SKILL.md";
const FILES = [MODE, "profile/rules.json", "profile/red-lines.json", "profile/autonomy.json"];
const rule = (id: string, text: string, why = "เหตุผล") => ({ id, layer: "work", rule: text, why, source: "s", status: "stated", confirmations: 0 });
const mode = (...sections: string[]) => `---\nname: nok-mode\n---\n\n# nok-mode\n\nเจ้าของคือ nok\n\n${sections.join("\n\n")}\n`;
const TALK = "## Talk (short)\n\n- ตอบสั้น";
const VERIFY = "## Verify\n\n- เปิดดูของจริง\n\n```md\n## not a section\n```";

let s: Sandbox;
const boxes: Sandbox[] = [];

const read = (box: Sandbox, rel: string) => readFileSync(join(box.repo, rel), "utf8");
const all = (box: Sandbox) => FILES.map((f) => read(box, f));
const rules = (box: Sandbox): ReturnType<typeof rule>[] => JSON.parse(read(box, "profile/rules.json")).rules;
const writeRules = (box: Sandbox, ...list: object[]) => box.write("profile/rules.json", `${JSON.stringify({ rules: list }, null, 1)}\n`);
const save = (box: Sandbox) => expect(box.twin(["machines"]).code).toBe(0);
const identity = (box: Sandbox, ...args: string[]) => box.twin(["identity", ...args]);
const log = (box: Sandbox) => identity(box, "log").out.trim().split("\n").map((line) => ({ line, hash: line.split(" · ")[1] ?? "" }));

function boot(): Sandbox {
  const box = sandbox("twin-versions-");
  boxes.push(box);
  box.git(box.repo, "init", "-q", "-b", "main");
  expect(box.twin(["setup", "nok", "--no-schedule", "--no-sync"]).code).toBe(0);
  return box;
}

beforeEach(() => {
  s = boot();
  s.write(MODE, mode(TALK, VERIFY));
  writeRules(s, rule("video", "อัดวิดีโอทุกงาน", "ยกเว้นงานเล็ก"), rule("thai", "ตอบไทย"));
  s.write("profile/red-lines.json", `${JSON.stringify({ redLines: [{ id: "no-prod", never: "deploy", why: "w", source: "s" }] }, null, 2)}\n`);
  s.write("profile/autonomy.json", '{ "categories": [\n  { "id": "push", "name": "push", "level": "ask", "why": "w", "source": "s" }\n] }\n');
  save(s);
}, 120_000);

afterEach(() => {
  for (const box of boxes.splice(0)) box.remove();
});

test("a version says what changed by entry, and a snapshot that touches no identity file is not one", () => {
  const first = log(s);
  s.write("notes/2026-12-01-x.md", "---\nkind: fact\n---\n# x\n");
  save(s);
  expect(log(s)).toEqual(first);
  writeRules(s, rule("video", "อัดเฉพาะ issue"), rule("new", "ใหม่"));
  s.write(MODE, mode("## Talk (even shorter)\n\n- ตอบสั้นมาก", VERIFY));
  save(s);
  const [latest, before] = log(s);
  expect(log(s)).toHaveLength(first.length + 1);
  expect(before).toEqual(first[0]!);
  expect(latest?.line).toContain("~video");
  expect(latest?.line).toContain("+new");
  expect(latest?.line).toContain("-thai");
  expect(latest?.line).toContain("~Talk");
  expect(latest?.line).not.toContain("Verify");

  writeRules(s, rule("video", "ยังไม่ได้เก็บ"), rule("new", "ใหม่"));
  const live = identity(s, "diff", before!.hash).out;
  expect(live).toContain("rule เดิม: อัดวิดีโอทุกงาน");
  expect(live).toContain("rule ใหม่: ยังไม่ได้เก็บ");
  const stored = identity(s, "diff", before!.hash, latest!.hash).out;
  expect(stored).toContain("rule ใหม่: อัดเฉพาะ issue");
  expect(stored).toContain("+ - ตอบสั้นมาก");
  expect(identity(s, "diff", latest!.hash, latest!.hash).out).toContain("เหมือนกันทุกข้อ");
}, 120_000);

test("a deleted rule comes back alone: later rules stay, unsaved edits are kept in the log, and doing it twice changes nothing", () => {
  const old = log(s)[0]!.hash;
  writeRules(s, rule("thai", "ตอบไทยเสมอ"), rule("later", "เพิ่มทีหลัง"));
  const edited = all(s);
  const r = identity(s, "restore", old, "video");
  expect(r.err).toBe("");
  expect(r.code).toBe(0);
  expect(r.out).toContain("ยกเว้นงานเล็ก");
  expect<unknown>(rules(s)).toEqual([{ ...rule("video", "อัดวิดีโอทุกงาน", "ยกเว้นงานเล็ก"), confirmed: today }, rule("thai", "ตอบไทยเสมอ"), rule("later", "เพิ่มทีหลัง")]);
  expect(read(s, "state/mode.md")).toContain("อัดวิดีโอทุกงาน");
  const [restored, before] = log(s);
  expect(restored?.line).toContain("ย้อน video จาก");
  const versions = log(s).length;
  expect(identity(s, "restore", old, "video").out).toContain("ไม่ได้เปลี่ยนอะไร");
  expect(log(s)).toHaveLength(versions);
  expect(identity(s, "restore", before!.hash, "--all", "--yes").code).toBe(0);
  expect(all(s)).toEqual(edited);
}, 120_000);

test("a prose section comes back whole and in its place, whether it was changed or removed", () => {
  const original = read(s, MODE);
  const old = log(s)[0]!.hash;
  s.write(MODE, mode("## Talk\n\n- ยาว", VERIFY, "## Later\n\n- ใหม่"));
  expect(identity(s, "restore", old, "talk").code).toBe(0);
  expect(read(s, MODE)).toBe(mode(TALK, VERIFY, "## Later\n\n- ใหม่"));
  s.write(MODE, mode(TALK));
  expect(identity(s, "restore", old, "Talk (short)").out).toContain("ไม่ได้เปลี่ยนอะไร");
  expect(identity(s, "restore", old, "Verify").code).toBe(0);
  expect(read(s, MODE)).toBe(original);
}, 120_000);

test("the whole identity comes back byte for byte, only after naming what that removes", () => {
  const original = all(s);
  const old = log(s)[0]!.hash;
  writeRules(s, rule("video", "ใหม่"), rule("later", "เพิ่มทีหลัง"));
  s.write(MODE, mode(TALK));
  const edited = all(s);
  const asked = identity(s, "restore", old, "--all");
  expect(asked.code).toBe(1);
  expect(asked.err).toContain("later");
  expect(asked.err).not.toContain("video");
  expect(all(s)).toEqual(edited);
  expect(identity(s, "restore", old, "--all", "--yes").code).toBe(0);
  expect(all(s)).toEqual(original);
}, 120_000);

test("what cannot be restored safely is refused and nothing is written", () => {
  writeRules(s, { id: "video", rule: "ไม่มี layer" });
  save(s);
  const broken = log(s)[0]!.hash;
  s.write("profile/rules.json", "{ พัง\n");
  save(s);
  const unreadable = log(s)[0]!.hash;
  writeRules(s, rule("video", "ดี"), rule("later", "ใหม่"), rule("push", "ชื่อซ้ำกับหมวด"));
  save(s);
  const good = log(s)[0]!.hash;
  const before = all(s);
  const versions = log(s);
  const refused = [
    ["restore", "0000000", "video"],
    ["restore", "HEAD", "video"],
    ["restore", broken, "later"],
    ["restore", broken, "nothing"],
    ["restore", good, "push"],
    ["restore", broken, "video"],
    ["restore", unreadable, "--all", "--yes"],
    ["restore", good],
    ["restore", good, "video", "--yes"],
    ["restore", good, "video", "--all"],
    ["diff"],
    ["log", "x"],
    ["nope"],
  ];
  for (const args of refused) {
    const r = identity(s, ...args);
    expect({ args, code: r.code, said: r.err.length > 0 }).toEqual({ args, code: 1, said: true });
  }
  expect(all(s)).toEqual(before);
  expect(log(s)).toEqual(versions);
  s.write("profile/rules.json", "{ พัง\n");
  expect(identity(s, "restore", good, "video").code).toBe(1);
  expect(read(s, "profile/rules.json")).toBe("{ พัง\n");
  expect(identity(s, "diff", good).out).toContain("rules.json");
  expect(identity(s, "restore", good, "autonomy:push").out).toContain("ไม่ได้เปลี่ยนอะไร");
}, 120_000);

test("a name that is there twice, a file that is missing or cannot be read, and an old version without a file are refused, never guessed", () => {
  const complete = log(s)[0]!.hash;
  s.write(MODE, mode("## Talk (a)\n\n- a", "## Talk (b)\n\n- b"));
  writeRules(s, rule("x", "หนึ่ง"), rule("x", "สอง"));
  rmSync(join(s.repo, "profile/red-lines.json"));
  save(s);
  const twice = log(s)[0]!.hash;
  s.write(MODE, mode("## Talk (b)\n\n- b"));
  writeRules(s, rule("x", "สอง"));
  const before = [read(s, MODE), read(s, "profile/rules.json")];
  for (const part of ["Talk", "Talk (a)", "x"]) expect(identity(s, "restore", twice, part).code).toBe(1);
  expect(identity(s, "restore", twice, "--all", "--yes").err).toContain("red-lines.json");
  expect([read(s, MODE), read(s, "profile/rules.json")]).toEqual(before);
  s.write("profile/rules.json", "{ พัง\n");
  expect(identity(s, "restore", complete, "--all").err).toContain("rules.json");
  rmSync(join(s.repo, MODE));
  expect(identity(s, "restore", complete, "Talk").code).toBe(1);
  expect(existsSync(join(s.repo, MODE))).toBe(false);
}, 120_000);

test("an edit made while a restore is saving is kept, and a restore whose own save fails says so", () => {
  const old = log(s)[0]!.hash;
  writeRules(s, rule("thai", "ตอบไทย"));
  const rulesFile = join(s.repo, "profile/rules.json");
  const during = `${JSON.stringify({ rules: [rule("thai", "ตอบไทย"), rule("meanwhile", "แก้ระหว่างนั้น")] }, null, 1)}\n`;
  writeFileSync(join(s.work, "during.json"), during);
  const stub = join(s.bin, "git");
  writeFileSync(stub, `#!/bin/sh\ncase "$*" in *commit-tree*) cp "${join(s.work, "during.json")}" "${rulesFile}";; esac\nexec /usr/bin/git "$@"\n`, { mode: 0o755 });
  expect(identity(s, "restore", old, "video").code).toBe(1);
  expect(read(s, "profile/rules.json")).toBe(during);
  writeFileSync(stub, `#!/bin/sh\ncase "$*" in *commit-tree*ย้อน*) exit 1;; esac\nexec /usr/bin/git "$@"\n`, { mode: 0o755 });
  const r = identity(s, "restore", old, "video");
  rmSync(stub);
  expect(r.code).toBe(0);
  expect(r.out).toContain("ยังเก็บเป็นรุ่นไม่ได้");
  expect(rules(s).map((x) => x.id)).toEqual(["video", "thai", "meanwhile"]);
  save(s);
  expect(log(s)[0]?.line).toContain("+video");
}, 120_000);

test("on one computer a folder the owner deleted never stops a restore", () => {
  s.write("journal/2026-12-01.md", "# x\n");
  save(s);
  const old = log(s)[0]!.hash;
  rmSync(join(s.repo, "journal"), { recursive: true });
  writeRules(s, rule("thai", "ตอบไทย"));
  expect(identity(s, "restore", old, "video").err).toBe("");
  expect(rules(s).map((r) => r.id)).toEqual(["video", "thai"]);
}, 120_000);

test("before any backup there is nothing to list, and a restore waits for the backup that holds the lock", () => {
  const old = log(s)[0]!.hash;
  writeRules(s, rule("thai", "ตอบไทย"));
  const holder = Bun.spawn(["sh", "-c", `echo $$ > "${join(s.repo, "state/backup.lock")}"; sleep 2; rm "${join(s.repo, "state/backup.lock")}"`]);
  Bun.sleepSync(300);
  expect(identity(s, "restore", old, "video").code).toBe(0);
  expect(holder.killed).toBe(false);
  expect(rules(s).map((r) => r.id)).toEqual(["video", "thai"]);
  s.git(s.repo, "update-ref", "-d", "refs/twin/backup");
  expect(identity(s, "log").out).toContain("ยังไม่มีรุ่น");
}, 120_000);

test("two computers list each other's versions, newest first, and a merge never drops one", () => {
  const remote = join(s.work, "backup.git");
  mkdirSync(remote);
  Bun.spawnSync(["git", "init", "-q", "--bare", remote]);
  s.git(s.repo, "remote", "add", "backup", remote);
  s.twin(["profile", "onboarded=today"]);
  save(s);
  const b = boot();
  expect(b.twin(["machines", "join", remote]).code).toBe(0);
  for (const box of [s, b, s]) save(box);

  const old = log(s)[0]!.hash;
  const original = all(s);
  writeRules(s, rule("only-a", "ลองบนเครื่อง A"));
  const tried = all(s);
  expect(identity(s, "restore", old, "--all", "--yes").code).toBe(0);
  expect(all(s)).toEqual(original);
  b.write("notes/2026-12-05-b.md", "---\nkind: fact\n---\n# b\n");
  save(b);
  save(s);
  const [restored, attempt] = log(s);
  expect(restored?.line).toContain("ย้อน ทั้งฉบับ");
  expect(attempt?.line).toContain("+only-a");

  save(b);
  expect(log(b)).toEqual(log(s));

  writeRules(s, ...rules(s), rule("undone", "ลองแล้วถอย"));
  save(s);
  expect(identity(s, "restore", log(s)[1]!.hash, "--all", "--yes").code).toBe(0);
  save(s);
  b.write("notes/2026-12-06-b.md", "---\nkind: fact\n---\n# b2\n");
  save(b);
  save(s);
  for (const box of [s, b]) expect(log(box).some((v) => v.line.includes("+undone"))).toBe(true);

  Bun.sleepSync(1100);
  writeRules(b, ...rules(b), rule("from-b", "แก้บนเครื่อง B"));
  save(b);
  Bun.sleepSync(1100);
  s.write(MODE, mode(TALK, VERIFY, "## From A\n\n- a"));
  save(s);
  save(b);
  const lines = log(s).map((v) => v.line);
  expect(log(b).map((v) => v.line)).toEqual(lines);
  const at = (text: string) => lines.findIndex((l) => l.includes(text) && !l.includes("รวมจาก 2 เครื่อง"));
  expect(at("+From A")).toBeGreaterThanOrEqual(0);
  expect(at("+from-b")).toBeGreaterThan(at("+From A"));
  expect(at("ย้อน ทั้งฉบับ")).toBeGreaterThan(at("+from-b"));
  const attemptNow = log(b).find((v) => v.line.includes("+only-a"));
  expect(attemptNow).toEqual(attempt);
  expect(identity(b, "restore", attempt!.hash, "--all", "--yes").code).toBe(0);
  expect(all(b)).toEqual(tried);
}, 120_000);

test("an owner who writes English reads the log, a diff and a restore in English, and may name an entry by its label in either language", () => {
  const en = (...args: string[]) => s.twin(["identity", ...args], "", { TWIN_LANG: "en" });
  const thai = /\p{Script=Thai}/u;
  const plain = (...sections: string[]) => `---\nname: nok-mode\n---\n\n# nok-mode\n\n${sections.join("\n\n")}\n`;
  writeRules(s, rule("video", "Record every job", "except small ones"));
  s.write(MODE, plain("## Talk\n\n- short"));
  save(s);
  const old = log(s)[0]!.hash;
  writeRules(s, rule("video", "Record only issues", "except small ones"), rule("new", "New", "because"));
  s.write("profile/red-lines.json", '{ "redLines": [] }\n');
  save(s);
  expect(en("log").out.split("\n")[0]).toMatch(/· Rules ~video, \+new · Never -no-prod · \d+ characters$/);
  const diff = en("diff", old).out;
  expect(diff).not.toMatch(thai);
  expect(diff).toContain("→ the one in use now");
  expect(diff).toContain("    rule before: Record every job\n    rule after: Record only issues");
  const restored = en("restore", old, "Rules: video");
  expect(restored.out).toMatch(/^restored video from \d{4}-\d\d-\d\d \([0-9a-f]{7}\) · kept as version [0-9a-f]{7}\nwhy of video: except small ones\nsessions do not load why/);
  expect(restored.out).not.toMatch(thai);
  expect(rules(s)[0]?.rule).toBe("Record every job");
  expect(en("restore", old, "เส้นห้าม: no-prod").code).toBe(0);
  expect(read(s, "profile/red-lines.json")).toContain("no-prod");
  expect(identity(s, "restore", old, "Never: no-prod").out).toContain("ไม่ได้เปลี่ยนอะไร");
  expect(en("restore", old, "nothing").err).toContain(`there is no nothing in version ${old} · it has: video, no-prod, push`);
}, 120_000);
