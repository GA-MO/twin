import { expect, test } from "bun:test";
import { type Flow, readFlow, sayFlow } from "../lib/flow.ts";

const flowOf = (...lines: string[]): Flow => {
  const read = readFlow(["flowchart TD", ...lines].join("\n"));
  if (read.kind !== "flow") throw new Error(`${read.kind} ${read.kind === "broken" ? read.line : ""}`);
  return read.flow;
};
const edges = (...lines: string[]) => flowOf(...lines).edges.map((e) => `${e.from}>${e.to}${e.label && ` ${e.label}`}${e.isDashed ? " dashed" : ""}${e.tips === "end" ? "" : ` ${e.tips}`}`);
const node = (line: string) => {
  const { title, detail, kind, isKey } = flowOf(line).nodes[0]!;
  return [title, detail, kind, isKey];
};

test("nodes are read in every shape, with a second line as the detail and any class as the one to notice", () => {
  expect(node("a[คนถาม]")).toEqual(["คนถาม", "", "box", false]);
  expect(node("a[assistant<br/>เรียกในนามคนนั้น]:::key")).toEqual(["assistant", "เรียกในนามคนนั้น", "box", true]);
  for (const line of ["a(x)", "a([x])", "a[[x]]", "a[(x)]", "a((x))", "a>x]", "a[/x/]"]) expect([line, node(line)]).toEqual([line, ["x", "", "box", false]]);
  for (const line of ["a{x}", "a{{x}}"]) expect(node(line)).toEqual(["x", "", "ask", false]);
  expect(node('a["f(x) [y] #quot;z#quot;"]')).toEqual(['f(x) [y] "z"', "", "box", false]);
  expect(node("a[**bold** and `code`]")[0]).toBe("bold and code");
  for (const said of ["read_flow_text", "user_id, org_id", "__init__.py", "*.ts and *.tsx", "2 * 3 * 4", "C:\\new folder"]) expect(node(`a["${said}"]`)[0]).toBe(said);
  expect(node('a["<b>Title</b><br/>f#40;x#41; &nbsp;&#39;y&#39;"]').slice(0, 2)).toEqual(["Title", "f(x)  'y'"]);
  expect(node('a["x" ]')[0]).toBe("x");
  expect(flowOf("a --> b", "click[User clicks] --> a", "style-guide[Guide] --> a").nodes.map((n) => n.title)).toEqual(["a", "b", "User clicks", "Guide"]);
  expect(node("คนถาม")[0]).toBe("คนถาม");
  expect(flowOf("a --> b", "a[Later named]", "b", "class a,b key").nodes.map((n) => [n.title, n.isKey])).toEqual([["Later named", true], ["b", true]]);
});

test("links are read with their words, their look, in chains and in groups", () => {
  expect(edges("a-->b", "a --> b", "a ---> b")).toEqual(["a>b", "a>b", "a>b"]);
  expect(edges("a -->|ถาม| b", 'a -->|"yes, go"| b', "a -- no way --> b", "a == big ==> b", "a -. maybe .-> b")).toEqual(["a>b ถาม", "a>b yes, go", "a>b no way", "a>b big", "a>b maybe dashed"]);
  expect(edges("a -.-> b", "a --- b", "a ==> b", "a <--> b", "a -.- b", "a === b")).toEqual(["a>b dashed", "a>b none", "a>b", "a>b both", "a>b dashed none", "a>b none"]);
  expect(edges("A --yes--> B", "A -- yes-->B", "A --yes --> B", "A ==big==> B", "A -.maybe.-> B", "A -- ok --- B", "A --only-if--> B")).toEqual(["A>B yes", "A>B yes", "A>B yes", "A>B big", "A>B maybe dashed", "A>B ok none", "A>B only-if"]);
  expect(edges("a[One] --> b{Two} -->|x| c", "a & b --> c & d")).toEqual(["a>b", "b>c x", "a>c", "a>d", "b>c", "b>d"]);
  expect(edges("sit-2 --> v1.2 --> a-b")).toEqual(["sit-2>v1.2", "v1.2>a-b"]);
  expect(edges("%% a comment", "a --> b;", "", "classDef key fill:#fff", "style a fill:#fff", "linkStyle 0 stroke:red", "click a href")).toEqual(["a>b"]);
});

test("a flowchart that cannot be read names its line, and another kind of diagram is left alone", () => {
  const broken = (...lines: string[]) => readFlow(["flowchart LR", ...lines].join("\n"));
  for (const line of ["a -->", "a[never closed", "--> b", "a b", "subgraph one", "a -->|open b", "class nobody key", "a --> [x]", "a --> a", "a -->|again| a", "a <-- b", "a --x b", "a --o b", "a --x b --> c", "a -- b", "a -- x -- b --> c", "a[\"x\" y] --> b", "class a", "click[User] --> a -->"]) expect([line, broken("x --> y", line)]).toEqual([line, { kind: "broken", line: line.replace(" key", "") }]);
  expect(readFlow("flowchart sideways\na-->b").kind).toBe("broken");
  expect(readFlow("flowchart TD").kind).toBe("broken");
  expect(broken(...Array.from({ length: 61 }, (_, i) => `n${i}`)).kind).toBe("broken");
  for (const text of ["sequenceDiagram\nA->>B: hi", "gantt", "", "flowcharts are nice"]) expect(readFlow(text)).toEqual({ kind: "other" });
  expect(readFlow("graph LR\na-->b")).toMatchObject({ kind: "flow", flow: { dir: "LR" } });
});

test("no line, however odd, keeps the reader from finishing", () => {
  const start = performance.now();
  for (const line of [`a${"-".repeat(20_000)}`, `a[${"[".repeat(20_000)}`, "a & ".repeat(5_000), `a -- ${"x ".repeat(10_000)}`, `${"ก".repeat(20_000)} --> b`, `class ${Array.from({ length: 40 }, (_, i) => `n${i}`).join(",")} สำคัญ`, `a -- ${" ".repeat(20_000)}x`]) readFlow(`flowchart TD\n${line}`);
  expect(performance.now() - start).toBeLessThan(1_000);
});

test("a flow can be said in words", () => {
  expect(sayFlow(flowOf("a[Ask] -->|now| b[Answer]", "b --> c[End]"))).toBe("Ask, now, to Answer. Answer to End");
  expect(sayFlow(flowOf("a[One<br/>first] --> b[Two]", "c[Alone]"))).toBe("One to Two. One: first. Alone");
});
