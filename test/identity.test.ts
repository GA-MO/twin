import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCoverage, renderIdentity, starterCoverage, todaysQuestions, type CoverageRow } from "../lib/identity.ts";
import { cueOf, importLine, quotes, tailLine } from "../lib/mode.ts";
import { sandbox } from "./harness.ts";

test("the starter coverage lists every layer and reads back as unknown", () => {
  const { rows, problems } = parseCoverage(starterCoverage());
  expect(problems).toEqual([]);
  expect(new Set(rows.map((r) => r.layer)).size).toBe(6);
  expect(rows.every((r) => r.confidence === 0 && r.lastAsked === null)).toBe(true);
});

test("rows written with layer ids or bold labels are read; rows that cannot be read are reported", () => {
  const { rows, problems } = parseCoverage(["| identity | บทบาท | 2 | 1 | - |", "| **งาน** | ลูกค้า | 1 | 0 | 2026-10-28 |", "| งาน | ลูกค้า | 7 | 1 | - |", "| งาน | ทีม |  | 1 | - |", "| งาน | ทีม | 1 | 1 | - | note |"].join("\n"));
  expect(rows.map((r) => r.layer)).toEqual(["identity", "work"]);
  expect(problems).toHaveLength(3);
});

test("daily questions come from the shallowest layers, one per layer, at most three a day", () => {
  const row = (layer: CoverageRow["layer"], topic: string, confidence: number, lastAsked: string | null = null): CoverageRow => ({ layer, topic, confidence, evidence: confidence, lastAsked });
  const rows = [row("identity", "บทบาท", 3), row("work", "ลูกค้า", 2), row("life", "หาความรู้", 0), row("life", "งานอดิเรก", 1), row("collab", "ละเอียดแค่ไหน", 1), row("tools", "แชท", 2, "2026-10-28")];
  const picks = todaysQuestions(rows, "2026-10-28");
  expect(picks.map((r) => r.topic)).toEqual(["หาความรู้", "ละเอียดแค่ไหน"]);
  expect(todaysQuestions(rows.map((r) => ({ ...r, lastAsked: "2026-10-28" })), "2026-10-28")).toEqual([]);
});

test("the mode import line survives spaces and Windows separators, which Claude Code would otherwise cut", () => {
  expect(importLine("/Users/a b/twin/state/mode.md")).toBe("@/Users/a\\ b/twin/state/mode.md");
  expect(importLine("C:\\Users\\John Doe\\twin\\state\\mode.md")).toBe("@C:/Users/John\\ Doe/twin/state/mode.md");
});

test("the identity probe expects the mode's last line and accepts it quoted loosely, never an empty or NONE answer", () => {
  const text = "<EXTREMELY_IMPORTANT>\n# x-mode\n\n## กฎ\n- ตรวจบนของจริงก่อนบอกว่าเสร็จ   งาน UI ต้องกดจริง\n</EXTREMELY_IMPORTANT>\n";
  const want = tailLine(text);
  expect(want).toBe("- ตรวจบนของจริงก่อนบอกว่าเสร็จ   งาน UI ต้องกดจริง");
  expect(want.replace(/^- /, "").startsWith(cueOf(want))).toBe(true);
  expect(quotes(want, cueOf(want))).toBe(false);
  expect(quotes("- short rule", cueOf("- short rule"))).toBe(false);
  expect(quotes(want, "ตรวจบนของจริงก่อนบอกว่าเสร็จ งาน UI ต้องกดจริง")).toBe(true);
  expect(quotes(want, "> - ตรวจบนของจริงก่อนบอกว่าเสร็จ งาน UI ต้องกดจริง เพราะ ...")).toBe(true);
  expect(quotes(want, "NONE")).toBe(false);
  expect(quotes(want, "")).toBe(false);
  expect(quotes("", "anything")).toBe(false);
  expect(tailLine("no marker\nlast line\n")).toBe("last line");
});

test("every session loads each red line, level and rule, and only the files keep why and where they came from", () => {
  const text = renderIdentity({
    redLines: [{ id: "a", never: "ลบ production", why: "WHY-LINE", source: "SRC-LINE" }],
    autonomy: [{ id: "b", name: "ลงงานลูกค้า", level: "ask", why: "WHY-LEVEL", source: "SRC-LEVEL", criteria: ["เกณฑ์หนึ่ง"], ceiling: "tell", ledger: { predicted: 0, correct: 0 } }],
    rules: [
      { id: "c", layer: "work", rule: "ตอบสั้น", why: "WHY-RULE", source: "SRC-RULE", status: "stated", confirmations: 0, about: "owner" },
      { id: "d", layer: "tools", rule: "ใช้ glab", why: "WHY-SEEN", source: "SRC-SEEN", status: "observed", confirmations: 0, about: "owner" },
    ],
    coverage: [],
    problems: ["rules.json: พัง"],
  });
  for (const part of ["- ห้ามลบ production", "| ลงงานลูกค้า | ถามก่อนทุกครั้ง (สูงสุด: ทำแล้วบอก) | เกณฑ์หนึ่ง |", "- ตอบสั้น\n", "- ใช้ glab (เห็นจากหลักฐาน)", "../rules.json", "rules.json: พัง"]) expect(text).toContain(part);
  expect(text).not.toMatch(/WHY-|SRC-/);
  expect(renderIdentity({ redLines: [], autonomy: [], rules: [], coverage: [], problems: [] })).toBe("");
});

test("an owner who writes English is asked to go on with onboard, asked one more thing a day, and has their history summed up in English", () => {
  const sb = sandbox("twin-identity-en-");
  try {
    const env = { TWIN_LANG: "en" };
    const profile = (onboarded: string | null) => sb.write("profile/twin.json", JSON.stringify({ name: "nok", os: process.platform, devRoot: null, capabilities: { pstack: false, browser: "none", claude: false }, collectors: {}, radar: null, onboarded }));
    const file = (path: string) => readFileSync(join(sb.repo, path), "utf8");
    profile(null);
    sb.write("profile/interview.md", "# onboard 2026-12-01\nAnswer: one\nตอบ: two\nAnswer:\n");
    sb.twin(["sync", "onboard"], "", env);
    expect(file("state/onboard/index.md")).toBe("onboard is not finished (2 answered): answer the last question, or type onboard\n");
    profile("2026-12-01");
    sb.write("profile/coverage.md", "| Layer | Topic | Confidence | Evidence | Last asked |\n|---|---|---|---|---|\n| Tools | chat | 0 | 0 | - |\n");
    sb.twin(["sync", "onboard"], "", env);
    expect(file("state/onboard/index.md")).toContain('nok would like to know 1 more thing about you: Tools/chat · type "ask me more"');
    sb.write("../home/.claude/projects/p/a.jsonl", JSON.stringify({ type: "user", timestamp: new Date().toISOString(), cwd: "/work/shop", message: { content: "fix the save button" } }));
    expect(sb.twin(["consent", "claudeCode", "on"], "", env).code).toBe(0);
    expect(sb.twin(["sync", "history"], "", env).out).toContain("history: ok");
    const history = file("state/history/index.md");
    expect(history).not.toMatch(/\p{Script=Thai}/u);
    expect(history).toContain("Level: a little: interview first, with the history as supporting evidence");
    expect(history).toContain("- claude-code: shop: 1");
  } finally {
    sb.remove();
  }
}, 60_000);
