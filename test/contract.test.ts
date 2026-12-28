import { expect, test } from "bun:test";
import { join } from "node:path";
import { KINDS, designRefs, parseBrief } from "../lib/briefs.ts";
import { ROOT } from "../lib/profile.ts";
import { PLAYBOOK_NAMED, promptContext, skillAsks } from "../lib/steps.ts";
import { FINDING_TAGS, RESOLUTIONS, REVIEW_ROUNDS, REVIEW_ROUNDS_CAP, contract, tasteSection } from "../lib/contract.ts";
import { isWindows } from "./system.ts";

const BRIEF = `title: Fix the button
ชนิด: bug
ขนาด: เล็ก
เป้าหมาย: ปุ่มบันทึกกดได้อีกครั้ง
อ้างอิง: src/save.ts
ห้าม: เพิ่ม dependency
เสร็จเมื่อ: กดบันทึกแล้วข้อมูลขึ้นในรายการ
ลงที่: push branch นี้เท่านั้น
อาการ: กดบันทึกแล้วไม่มีอะไรเกิดขึ้น
ทำซ้ำที่: ในเครื่อง ด้วย test
คงไว้: หน้ารายการเดิม`;

test("without pstack the worker gets the lean method and no poteto pointers", () => {
  const text = contract("nok", { kind: "lean" }, "th");
  expect(text).toContain("nok-mode");
  expect(text).toContain("No method plugin is installed");
  expect(text).not.toContain("poteto");
  expect(parseBrief(BRIEF, "nok", { kind: "lean" }).prompt).not.toContain("poteto");
  expect(text).not.toContain("Skills the engine checks");
  expect(text).not.toContain("the verify item below");
  const prompt = parseBrief(BRIEF.replace("ขนาด: เล็ก", "ขนาด: กลาง"), "nok", { kind: "lean" }).prompt;
  expect(prompt).not.toContain(PLAYBOOK_NAMED);
  expect(skillAsks(promptContext(prompt, "bug", ["src/save.ts"], true), [], [])).toEqual([]);
});

test("with pstack the worker is pointed at poteto-mode's playbook", () => {
  const text = contract("nok", { kind: "poteto", dir: "/p/skills/poteto-mode" }, "th");
  expect(text).toContain("/p/skills/poteto-mode/SKILL.md");
  expect(parseBrief(BRIEF, "nok", { kind: "poteto", dir: "/p" }).prompt).toContain("bug-fix playbook");
});

test("with pstack the worker copies the playbook's steps into its task list and names no skills for it", () => {
  const text = contract("nok", { kind: "poteto", dir: "/p/skills/poteto-mode" }, "th");
  expect(text).toContain("one TaskCreate item per playbook step");
  expect(text).toContain("skip: <reason>");
  for (const skill of ["how", "why", "architect", "tdd", "blast-radius", "typescript-best-practices", "deslop", "no-comments"]) expect(text).toContain(`- ${skill}: `);
  expect(text).toContain("still required: benchmark-checklist");
  expect(text).toContain("never a description of reading code yourself");
  for (const [kind, spec] of Object.entries(KINDS)) {
    const brief = ["title: Do the job", `ชนิด: ${kind}`, "ขนาด: กลาง", ...["goal", "reference", "never", "done when", "lands in", ...spec.lines].map((k) => `${k}: ${k === "design" ? "https://x.test/mock" : "x"}`)].join("\n");
    expect(parseBrief(brief, "nok", { kind: "poteto", dir: "/p" }).prompt).not.toMatch(/often fit|blast-radius|swarm|arena|fix-ci/);
  }
});

test("both methods have the worker list its own plain steps and mark them while it works", () => {
  for (const method of [{ kind: "lean" } as const, { kind: "poteto", dir: "/p" } as const]) {
    const text = contract("nok", method, "th");
    expect(text).toContain("three to seven TaskCreate items for this job");
    expect(text).toContain("in_progress");
  }
});

test("a brief missing its kind's lines is refused with what is missing", () => {
  expect(() => parseBrief(BRIEF.replace(/^คงไว้:.*$/m, ""), "nok", { kind: "lean" })).toThrow("คงไว้");
  for (const title of ["", "แก้ปุ่มบันทึก", "Fix ".repeat(20)]) expect(() => parseBrief(BRIEF.replace(/^title:.*$/m, `title: ${title}`), "nok", { kind: "lean" })).toThrow("title: <the job's name in English");
});

test("a secret line below the header, as in a pasted note, is ignored", () => {
  const brief = parseBrief(`${BRIEF}\n\nnote text\nsecret: trello-key`, "nok", { kind: "lean" });
  expect(brief.secrets).toEqual([]);
});

test("a secret that would overwrite a system variable is refused", () => {
  expect(() => parseBrief(BRIEF.replace("ชนิด: bug", "ชนิด: bug\nsecret: path"), "nok", { kind: "lean" })).toThrow("PATH");
});

test("both methods ask the worker to try unlisted inputs and list them, and put a reviewer on กลาง", () => {
  for (const method of [{ kind: "lean" } as const, { kind: "poteto", dir: "/p" } as const]) {
    const text = contract("nok", method, "th");
    expect(text).toContain("inputs_tried");
    expect(text).toContain("design reviewer, a subagent that did not write the change");
    expect(text).toMatch(/- medium: .*One independent reviewer/);
    expect(text).toMatch(/- small: .*No reviewer/);
  }
  expect(contract("nok", { kind: "poteto", dir: "/p" }, "th")).toContain("pstack:thermo-nuclear-review-subagent");
});

test("both methods cap review rounds, tag every finding and name every resolution the report schema takes", () => {
  for (const method of [{ kind: "lean" } as const, { kind: "poteto", dir: "/p" } as const]) {
    const text = contract("nok", method, "th");
    expect(text).toContain(`at most ${REVIEW_ROUNDS_CAP} per turn, and past ${REVIEW_ROUNDS} only`);
    expect(text).toContain(`raised in round ${REVIEW_ROUNDS} or later means`);
    expect(text).toContain(`still open after round ${REVIEW_ROUNDS_CAP}`);
    for (const tag of FINDING_TAGS) expect(text).toContain(`${tag} (`);
    const resolutions = text.slice(text.indexOf("with its resolution:"));
    for (const r of RESOLUTIONS) expect(resolutions).toMatch(new RegExp(`\\b${r}\\b`));
  }
});

test("the owner's taste becomes a section of the terms with its headings one level down and its intro left out", () => {
  const file = "# What the owner sends UI back for\n\nNotes for improve only.\n\n## 1. The same thing looks the same everywhere\n- 2026-11-17 \"button radius มันดูไม่เท่ากันหลายจุด\"\n";
  expect(tasteSection(file)).toBe('## What the owner sends UI back for\n\n### 1. The same thing looks the same everywhere\n- 2026-11-17 "button radius มันดูไม่เท่ากันหลายจุด"');
  expect(tasteSection("# only a title\n")).toBe("");
});

const UI = `title: Fix the button
ชนิด: ui
ขนาด: เล็ก
เป้าหมาย: เมนูชุดใช้ง่ายขึ้น
อ้างอิง: src/Menu.tsx
ห้าม: เพิ่ม dependency
เสร็จเมื่อ: เมนูตรงแบบ
ลงที่: push branch นี้เท่านั้น
คนใช้: แอดมิน
แบบ: ปุ่มชิดขวา
ต้นแบบ: src/components/SearchSelectInput.tsx · หน้า /orders
คงไว้: บันทึกได้`;

test("a design the brief only describes, keeps in a scratchpad, or cannot find is refused; one it points to becomes an ask", () => {
  const ui = (line: string, kind = "ui") => UI.replace("ชนิด: ui", `ชนิด: ${kind}`).replace(/^แบบ:.*$/m, `แบบ: ${line}`);
  expect(() => parseBrief(ui('ทำตามหน้าแบบส่วน A–E ทุกข้อในคอลัมน์ "แก้เป็น" · A รายการ: ป้ายสถานะเดียวต่อแถว'), "nok", { kind: "lean" })).toThrow("mentions a mock or a still");
  expect(() => parseBrief(ui("ภาพจำลอง 4 ภาพข้างบน (จอ 1280 และมือถือ 393)"), "nok", { kind: "lean" })).toThrow("path or URL");
  expect(() => parseBrief(ui("/private/tmp/claude-501/x/scratchpad/mock/index.html ส่วน A–E"), "nok", { kind: "lean" })).toThrow("scratchpad");
  expect(() => parseBrief(ui(isWindows ? "C:\\nobody-here\\mock.png" : "/usr/nobody-here/mock.png"), "nok", { kind: "lean" })).toThrow("does not exist");
  expect(() => parseBrief(ui(`${ROOT}/.twin-scratch/mock.png`), "nok", { kind: "lean" })).toThrow("scratchpad");
  expect(() => parseBrief(ui("/Users/someone/proj/.claude/worktrees/gamo-x/mock.png"), "nok", { kind: "lean" })).toThrow("scratchpad");
  expect(() => parseBrief(ui("หน้าใหม่โล่งกว่าเดิม", "ui-redo").replace("คงไว้:", "ของเดิม: https://uat.x.test\nคงไว้:"), "nok", { kind: "lean" })).toThrow("path or URL of the approved design");
  expect(parseBrief(ui("ทำ 2-3 แบบเป็นภาพนิ่งให้เจ้าของเลือกก่อน"), "nok", { kind: "lean" }).asks.filter((a) => a.id.startsWith("m"))).toEqual([]);
  for (const plain of ["ปุ่ม Save ให้เหมือนใน /users/settings", "เหมือนหน้า /home", "รูปสินค้าแสดงภาพแบบเต็มความกว้าง", "ทำให้หน้าแบบเดียวกับหน้า Orders", "ใช้ข้อมูล mock ก่อน"]) {
    const brief = parseBrief(ui(plain), "nok", { kind: "lean" });
    expect([plain, brief.asks.some((a) => a.id.startsWith("m"))]).toEqual([plain, false]);
  }
  expect(designRefs("Figma https://figma.com/x, https://figma.com/y")).toEqual(["https://figma.com/x", "https://figma.com/y"]);
  if (!isWindows) expect(designRefs('ภาพ "/usr/x/Desktop/Screenshot 2026-11-24 at 10.00.00.png" ส่วน D')).toEqual(["/usr/x/Desktop/Screenshot 2026-11-24 at 10.00.00.png"]);
  expect(designRefs("docs/plans/run-gate.md ส่วน Phase 2")).toEqual([join(ROOT, "docs/plans/run-gate.md")]);
  const mock = `${import.meta.dir}/contract.test.ts`;
  const pointed = parseBrief(ui(`${mock} ส่วน D`), "nok", { kind: "lean" }).asks;
  expect(pointed.find((a) => a.id === "m1")?.text).toContain(mock);
});

test("ต้นแบบ names what to match or reuse, one ask each, and ไม่มี needs a reason", () => {
  const asks = parseBrief(UI, "nok", { kind: "lean" }).asks.filter((a) => a.id.startsWith("c"));
  expect(asks.map((a) => a.id)).toEqual(["c1", "c2"]);
  expect(asks[0]?.text).toContain("src/components/SearchSelectInput.tsx");
  expect(() => parseBrief(UI.replace(/^ต้นแบบ:.*$/m, ""), "nok", { kind: "lean" })).toThrow("ต้นแบบ");
  expect(() => parseBrief(UI.replace(/^ต้นแบบ:.*$/m, "ต้นแบบ: ไม่มี"), "nok", { kind: "lean" })).toThrow("must say why");
  expect(parseBrief(UI.replace(/^ต้นแบบ:.*$/m, "ต้นแบบ: ไม่มี: หน้าแรกของ project"), "nok", { kind: "lean" }).asks.some((a) => a.id.startsWith("c"))).toBe(false);
});

test("a bug names where the owner saw it, and that place is an ask", () => {
  expect(() => parseBrief(BRIEF.replace(/^ทำซ้ำที่:.*\n/m, ""), "nok", { kind: "lean" })).toThrow("ทำซ้ำที่");
  expect(parseBrief(BRIEF, "nok", { kind: "lean" }).asks.find((a) => a.id === "r1")?.text).toBe("ในเครื่อง ด้วย test");
});

const ENGLISH = `title: Fix the save button
Kind: bug
size: medium
goal: the save button works again
reference: src/save.ts
never: add a dependency
done when: press save and the row shows in the list · reload and it is still there
lands in: push this branch only
symptom: pressing save does nothing
seen at: SIT in Chrome
keep: the list page`;
const THAI = /\p{Script=Thai}/u;

test("an owner who does not write Thai sends no Thai to the worker, whatever the kind of job", () => {
  for (const method of [{ kind: "lean" } as const, { kind: "poteto", dir: "/p" } as const]) {
    const terms = contract("nok", method, "en").replaceAll('"เก็บงาน:"', "");
    expect(terms).not.toMatch(THAI);
    for (const [kind, spec] of Object.entries(KINDS)) {
      const brief = ["title: Do the job", `kind: ${kind}`, "size: large", ...["goal", "reference", "never", "done when", "lands in", ...spec.lines].map((k) => `${k}: ${k === "design" ? "https://x.test/mock" : "x"}`)].join("\n");
      const parsed = parseBrief(brief, "nok", method);
      expect(parsed.lang).toBe("en");
      expect(parsed.prompt).not.toMatch(THAI);
    }
  }
});

test("a brief gives the same asks, kind and size in English and in Thai, and only the Thai one gets the word list", () => {
  const english = parseBrief(ENGLISH, "nok", { kind: "lean" });
  expect(english.asks.map((a) => `${a.id}: ${a.text}`)).toEqual(["d1: press save and the row shows in the list", "d2: reload and it is still there", "s1: pressing save does nothing", "r1: SIT in Chrome", "k1: the list page"]);
  const thai = parseBrief(BRIEF, "nok", { kind: "lean" });
  expect(thai.lang).toBe("th");
  expect(thai.asks.map((a) => a.id)).toEqual(["d1", "s1", "r1", "k1"]);
  expect(thai.prompt).toContain("Size small.");
  expect(english.prompt).toContain("Size medium.");
  expect(contract("nok", { kind: "lean" }, "th")).toContain("done when = เสร็จเมื่อ");
  expect(contract("nok", { kind: "lean" }, "en")).not.toContain("names its lines and sizes in Thai");
});

test("an English brief is refused in its own words, and a quoted Thai word does not turn it Thai", () => {
  const lean = { kind: "lean" } as const;
  expect(() => parseBrief(ENGLISH.replace(/^keep:.*$/m, ""), "nok", lean)).toThrow("is missing: keep");
  expect(() => parseBrief(ENGLISH.replace("size: medium", "size: huge"), "nok", lean)).toThrow("size must be small | medium | large");
  expect(() => parseBrief("fix the button please", "nok", lean)).toThrow('a brief needs "kind: <');
  expect(parseBrief(ENGLISH.replace("the save button works", 'the "บันทึก" button works'), "nok", lean).lang).toBe("en");
  const ui = ENGLISH.replace("Kind: bug", "kind: ui") + "\nusers: admins\ndesign: button on the right\nmatch: none";
  expect(() => parseBrief(ui, "nok", lean)).toThrow("must say why");
  expect(parseBrief(ui.replace("match: none", "match: none: first page of the project"), "nok", lean).asks.some((a) => a.id.startsWith("c"))).toBe(false);
  expect(() => parseBrief(ui.replace("button on the right", "as in the approved stills").replace("match: none", "match: /orders"), "nok", lean)).toThrow("mentions a mock or a still");
});

test("everyday English on the design line is not taken for a design that was left out", () => {
  const ui = (design: string) => `${ENGLISH.replace("Kind: bug", "kind: UI")}\nusers: admins\ndesign: ${design}\nmatch: /orders`;
  for (const plain of ["replace the mock avatar with the real one", "mock data is fine", "show approved images before pending ones", "use the approved design tokens", "text in the stills list"]) expect(parseBrief(ui(plain), "nok", { kind: "lean" }).kind).toBe("ui");
  for (const pointed of ["as in the mockups the owner approved", "follow the mock", "same as the approved still"]) expect(() => parseBrief(ui(pointed), "nok", { kind: "lean" })).toThrow("mentions a mock or a still");
});

test("the size the engine reads back is its own line, not the owner's words", () => {
  const { prompt } = parseBrief(ENGLISH.replace("the save button works again", "the owner can pick Size M. and buy it"), "nok", { kind: "lean" });
  expect(promptContext(prompt, "bug", [], false).size).toBe("medium");
});
