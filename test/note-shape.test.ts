import { expect, test } from "bun:test";
import { countOf, eventOf, readShape } from "../lib/note-shape.ts";
import { bodyOf, checkNote } from "../lib/notes.ts";

const head = (more = "", kind = "todo", status = "open") => `---\nkind: ${kind}\nstatus: ${status}\n${more}---\n# Title\n\n`;
const known = (file: string) => file === "2026-01-01-here.md";
const faults = (text: string) => checkNote(text, known, (name) => name === "a.png").map((f) => f.problem);

test("steps are counted without the ones that were cut", () => {
  const count = (body: string) => countOf(readShape(`## Steps\n${body}`).steps);
  expect(count("- [x] a\n- [ ] b\n- [ ] ~~c~~\n- [x] ~~d~~")).toEqual({ done: 1, all: 2 });
  expect([count("- [ ] ~~c~~"), count("")]).toEqual([null, null]);
});

test("a note is read as its first words, its steps, what happened newest first, and everything else untouched", () => {
  const shape = readShape(bodyOf(`${head()}The bill is out,\nthe money is not in.

## Steps
- [x] Invoice sent · 4 Dec · IV-3
- [ ] Paid
- [ ] ~~Call them~~ · not needed

Two words about the bank.

## Story
- 2026-12-04 Bill sent · with the PDF · emailed
- 2026-12-18 Not paid yet

## Notes
- [ ] a box that is not a step
- 2026-01-01 a date that is not the story
`));
  expect(shape.lead).toBe("The bill is out, the money is not in.");
  expect(shape.steps).toEqual([
    { name: "Invoice sent", detail: "4 Dec · IV-3", state: "done", line: "- [x] Invoice sent · 4 Dec · IV-3" },
    { name: "Paid", detail: "", state: "open", line: "- [ ] Paid" },
    { name: "Call them", detail: "not needed", state: "cut", line: "- [ ] ~~Call them~~ · not needed" },
  ]);
  expect(shape.story).toEqual([
    { date: "2026-12-18", what: "Not paid yet", by: "", mark: null, commits: [] },
    { date: "2026-12-04", what: "Bill sent · with the PDF", by: "emailed", mark: null, commits: [] },
  ]);
  expect(shape.rest).toBe("## Steps\n\nTwo words about the bank.\n\n\n## Notes\n- [ ] a box that is not a step\n- 2026-01-01 a date that is not the story");
});

test("nothing is taken out of a note that has none of the parts, and code is never read as one", () => {
  const plain = "- a list first\n\n## Plan\n\n1. one";
  expect(readShape(plain)).toEqual({ lead: "", diagram: "", options: [], steps: [], story: [], rest: plain });
  const fenced = "```md\n## Steps\n- [x] an example\n```\n\n## Story of the harbor\n- 2026-01-01 not ours";
  expect(readShape(fenced)).toEqual({ lead: "", diagram: "", options: [], steps: [], story: [], rest: fenced });
  expect(readShape("")).toEqual({ lead: "", diagram: "", options: [], steps: [], story: [], rest: "" });
  const long = "word ".repeat(80).trim();
  expect(readShape(long)).toEqual({ lead: "", diagram: "", options: [], steps: [], story: [], rest: long });
  expect(readShape("## Story\n").rest).toBe("");
});

test("the check names each thing that makes a note wrong and nothing else", () => {
  const good = `${head("project: shop\nwaiting: Client, Bangkok, 2026-12-04\nnext: Draft a reminder\n")}See notes/2026-01-01-here.md, notes/<date>-<slug>.md and x/notes/2026-01-01-gone.md.\n\n## Steps\n- [x] Sent\n- [ ] Paid\n\n## Story\n- 2026-12-04 Sent\n`;
  expect(faults(good)).toEqual([]);
  expect(faults(head())).toEqual([]);
  expect(faults("# no frontmatter")).toHaveLength(1);
  expect(faults(head("", "plan"))[0]).toStartWith("kind: ");
  for (const typo of ["wating", "due-date"]) expect(faults(head(`${typo}: 2026-12-04\n`))[0]).toContain(typo);
  for (const waiting of ["Client", "Client 2026-12-04", ", 2026-12-04", "Client, 4 Dec", "Client, 2026-02-31", "Client, 2026-12", "Client, 2026"]) expect(faults(head(`waiting: ${waiting}\n`))[0]).toStartWith("waiting: ");
  expect(faults(head(`next: ${"x".repeat(61)}\n`))[0]).toContain("61");
  expect(faults(`${head()}## Steps\nask them\n`)).toHaveLength(1);
  expect(faults(`${head()}## Story\n- 4 Dec Sent\n- 2026-13-04 Sent\n- 2026-12-04 Sent\n`)).toHaveLength(2);
  expect(faults(`${head()}See notes/2026-01-02-gone.md and again notes/2026-01-02-gone.md`)).toHaveLength(1);
});

test("a finished note may not hold an open step, and one that was cut is not open", () => {
  const steps = "## Steps\n- [x] Sent\n- [ ] ~~Call~~\n";
  expect(faults(`${head("", "todo", "done")}${steps}`)).toEqual([]);
  expect(faults(`${head("", "todo", "done")}${steps}- [ ] Paid\n`)).toHaveLength(1);
  expect(faults(`${head("", "todo", "dropped")}${steps}- [ ] Paid\n`)).toEqual([]);
});

test("commits at the end of a story line are kept apart from who did it", () => {
  const read = (line: string) => eventOf(`- 2026-12-04 ${line}`);
  expect(read("On the test site · Nok · 4b1f2ac, 99e8d7c1")).toEqual({ date: "2026-12-04", what: "On the test site", by: "Nok", mark: null, commits: ["4b1f2ac", "99e8d7c1"] });
  expect(read("On the test site · 4b1f2ac")).toEqual({ date: "2026-12-04", what: "On the test site", by: "", mark: null, commits: ["4b1f2ac"] });
  expect(read("Seen · Nok · checked UAT · 4b1f2ac")).toEqual({ date: "2026-12-04", what: "Seen", by: "Nok", mark: { kind: "checked", stage: "UAT" }, commits: ["4b1f2ac"] });
  expect(read("Sent up · on test site")?.mark).toEqual({ kind: "on", stage: "test site" });
  expect(read("checked UAT")).toMatchObject({ what: "checked UAT", mark: null });
  expect(read("Painted · defaced")?.by).toBe("defaced");
  expect(read("4b1f2ac")?.what).toBe("4b1f2ac");
});

test("a number at the end of a story line is not taken for a commit, and code on one line is not an open block", () => {
  expect(eventOf("- 2026-12-05 Paid in full · 2500000")).toEqual({ date: "2026-12-05", what: "Paid in full", by: "2500000", mark: null, commits: [] });
  expect(readShape("```bun test``` passes.\n\n## Steps\n- [x] Sent").steps).toHaveLength(1);
});

test("a link between notes is read in every form it is written, and an item over two lines is reported", () => {
  const here = "2026-01-01-here.md";
  for (const link of [`[notes/${here}](${here})`, `[it](notes/${here})`, `notes/${here}|notes/${here}`, `\`notes/${here}\``, `notes/${here}.`]) expect(faults(`${head()}See ${link}`)).toEqual([]);
  expect(faults(`${head()}## Steps\n- [x] Pack\n  - passport\n\n## Story\n- 2026-12-04 Asked for\n  a new color\n`)).toHaveLength(2);
});

test("a note names the one that replaced it by its file, and that note has to be there", () => {
  expect(faults(head("replaced: 2026-01-01-here.md\n"))).toEqual([]);
  expect(faults(head("replaced: notes/2026-01-01-here.md\n"))).toEqual([]);
  expect(faults(head("replaced: 2026-01-02-gone.md\n"))).toHaveLength(1);
  expect(faults(head("replaced: the new one\n"))[0]).toStartWith("replaced: ");
});

test("options are read with their picture and the one that was picked, and never as steps", () => {
  const shape = readShape("Pick one.\n\n## Options\n- [x] A · floats · light · a.png\n- [ ] B · pushes the page\n- [ ] ~~C~~ · too slow · c.mp4\n\n## Steps\n- [ ] Build it");
  expect(shape.options).toEqual([
    { name: "A", detail: "floats · light", picture: "a.png", state: "done" },
    { name: "B", detail: "pushes the page", picture: null, state: "open" },
    { name: "C", detail: "too slow", picture: "c.mp4", state: "cut" },
  ]);
  expect(shape.steps).toHaveLength(1);
  expect(shape.rest).toBe("");
  expect(readShape("## Options\n- [ ] a.png").options[0]).toMatchObject({ name: "a.png", picture: null });
});

test("the check wants an option, one pick at most and the pictures it names", () => {
  const options = (...lines: string[]) => faults(`${head()}## Options\n${lines.join("\n")}\n`);
  expect(options("- [x] A · light · a.png", "- [ ] B")).toEqual([]);
  expect(options("A or B")).toHaveLength(1);
  expect(options("- [x] A", "- [x] B")).toHaveLength(1);
  expect(options("- [ ] A · gone.png")).toHaveLength(1);
  expect(options("- [ ] A · gone.mp4", "- [x] B · gone.png")).toEqual([]);
  expect(faults(`${head("", "decision", "done")}## Options\n- [ ] A\n`)).toEqual([]);
});

test("a diagram above the first heading is taken as the note's own, and one further down stays in the text", () => {
  const block = "```mermaid\nflowchart TD\n  a --> b\n```";
  const top = readShape(`How it goes.\n\n${block}\n\nMore words.\n\n## Steps\n- [ ] One`);
  expect([top.lead, top.diagram, top.rest]).toEqual(["How it goes.", block, "More words."]);
  const below = readShape(`How it goes.\n\n## Why\n\n${block}`);
  expect([below.diagram, below.rest]).toEqual(["", `## Why\n\n${block}`]);
  expect(readShape("```mermaid\nflowchart TD\n a --> b").diagram).toBe("");
  const example = `\`\`\`\`md\n${block}\n\`\`\`\``;
  expect([readShape(example).diagram, readShape(example).rest]).toEqual(["", example]);
  expect(readShape("```mermaid\nflowchart TD\n a --> b\n````\n\nAfter\n\n```\ncode\n```").rest).toBe("After\n\n```\ncode\n```");
});

test("the check names the line of a flowchart it cannot read and says nothing about other diagrams", () => {
  const diagram = (...lines: string[]) => faults(`${head()}\`\`\`mermaid\n${lines.join("\n")}\n\`\`\`\n`);
  expect(diagram("flowchart TD", "a[One] --> b{Two}")).toEqual([]);
  expect(diagram("sequenceDiagram", "A->>B: hi")).toEqual([]);
  expect(diagram("flowchart TD", "a --> b", "subgraph x")[0]).toContain("subgraph x");
});
