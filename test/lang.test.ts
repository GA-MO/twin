import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob } from "bun";
import { isChase, isCorrection, replyTo, sendsBack } from "../lib/decisions.ts";
import { parseCoverage } from "../lib/identity.ts";
import { langWritten, localeLang } from "../lib/lang.ts";
import { sandbox, type Sandbox } from "./harness.ts";

const of = (thai: number, other: number) => [...Array<string>(thai).fill("แก้ปุ่มนี้"), ...Array<string>(other).fill("fix this button")];

test("the language is the one the owner writes: some Thai among English is a Thai owner, a rare Thai word is not, and a few messages say nothing yet", () => {
  expect(langWritten(of(10, 30))).toBe("th");
  expect(langWritten(of(1, 60))).toBe("en");
  expect(langWritten(of(5, 5))).toBeNull();
  expect(langWritten([...of(300, 0), ...of(0, 200)])).toBe("en");
  expect(localeLang("en_TH")).toBe("th");
});

let s: Sandbox;
beforeAll(() => {
  s = sandbox("twin-lang-");
  expect(s.twin(["setup", "nok", "--no-schedule", "--no-doctor"]).code).toBe(0);
}, 120_000);
afterAll(() => s.remove());

const shown = () => s.twin(["runs", "nothing-here"], "", { TWIN_LANG: "", LANG: "en_TH.UTF-8", LC_ALL: "en_TH.UTF-8" }).err;

test("what the owner writes wins over the computer's region, and what they chose wins over both", () => {
  const thai = /\p{Script=Thai}/u;
  s.write("state/history/language", "en\n");
  expect(shown()).not.toMatch(thai);
  expect(s.twin(["profile", "language=th"]).code).toBe(0);
  expect(shown()).toMatch(thai);
  expect(s.twin(["profile", "language=auto"]).code).toBe(0);
  expect(shown()).not.toMatch(thai);
  expect(s.twin(["profile", "language=fr"]).err).toContain("language must be th, en or auto");
});

test("an owner who writes English meets no Thai: not in setup, the commands, the brief, or any file twin writes for them", () => {
  const en = sandbox("twin-lang-en-");
  try {
    const env = { TWIN_LANG: "en" };
    const read = (dir: string): string[] =>
      [...new Glob("**/*.{md,json,txt}").scanSync({ cwd: join(en.repo, dir), dot: true })].map((f) => `${dir}/${f}\n${readFileSync(join(en.repo, dir, f), "utf8")}`);
    const setup = en.twin(["setup", "nok", "--no-schedule", "--no-doctor"], "", env);
    expect(setup.code).toBe(0);
    en.write("notes/2026-12-01-call.md", "---\nkind: todo\nstatus: open\ndue: 2026-12-02\n---\n# Call the bank\n");
    en.write("notes/2026-12-02-broken.md", "no frontmatter here\n");
    const said = [setup, ...[[], ["sync"], ["identity"], ["brief"], ["todo"], ["runs"], ["consent"], ["profile"], ["skills"], ["doctor", "1"], ["machines"], ["clean", "--dry"], ["audit"], ["patterns"], ["followup"], ["nothing-like-this"]].map((args) => en.twin(args, "", env))];
    const thai = [...said.map((r) => r.out + r.err), ...read("state"), ...read("profile")].flatMap((text) => text.split("\n").filter((line) => /\p{Script=Thai}/u.test(line)));
    expect(thai).toEqual([]);
    expect(en.twin(["brief"], "", env).out).toContain("Call the bank");
    expect(en.twin(["identity"], "", env).code).toBe(0);
  } finally {
    en.remove();
  }
}, 240_000);

test("coverage written in one language is read in the other", () => {
  const row = (layer: string) => `| ${layer} | tone | 2 | 1 | 2026-12-01 |`;
  for (const layer of ["ทำงานกับเขา", "Working with them", "collab"]) expect(parseCoverage(row(layer))).toEqual({ rows: [{ layer: "collab", topic: "tone", confidence: 2, evidence: 1, lastAsked: "2026-12-01", isSkipped: false }], problems: [] });
});

test("an owner's English is read for what it means: a yes, a no, a complaint, a send-back, and plain talk is none of them", () => {
  const exchange = (said: string) => ({ at: new Date(0), asked: "", said });
  for (const yes of ["yes", "go ahead", "go for it", "ok do it", "no problem, go ahead", "sounds good to me"]) expect([yes, replyTo(yes, "")]).toEqual([yes, "agreed"]);
  for (const no of ["no", "no, keep the old one", "don't push yet", "not yet"]) expect([no, replyTo(no, "")]).toEqual([no, "objected"]);
  for (const kind of ["no need to ask, do it", "don't forget to push after"]) expect(replyTo(kind, "")).not.toBe("objected");
  for (const wrong of ["that's not what I asked", "I already told you to use tabs", "did you even test it"]) expect(isCorrection(exchange(wrong))).toBe(true);
  for (const talk of ["I told Bob we ship on Friday", "why do you recommend B?"]) expect(isCorrection(exchange(talk))).toBe(false);
  expect(isChase(exchange("where are we on the login page?"))).toBe(true);
  expect(isChase(exchange("How far apart should the cards be?"))).toBe(false);
  expect(sendsBack("the header is still broken on the phone")).toBe(true);
  expect(sendsBack("The calendar collector is off by default, add a toggle")).toBe(false);
});
