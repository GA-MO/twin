import { afterAll, beforeAll, expect, test } from "bun:test";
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
