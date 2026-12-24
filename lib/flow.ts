export type FlowNode = { id: string; title: string; detail: string; kind: "box" | "ask"; isKey: boolean };
export type FlowEdge = { from: string; to: string; label: string; isDashed: boolean; tips: "end" | "both" | "none" };
export type Flow = { dir: "TB" | "BT" | "LR" | "RL"; nodes: FlowNode[]; edges: FlowEdge[] };
export type FlowRead = { kind: "flow"; flow: Flow } | { kind: "broken"; line: string } | { kind: "other" };

const NODES_MAX = 60;
const EDGES_MAX = 120;
const DIRS = ["TB", "BT", "LR", "RL"] as const;
const HEAD = /^(?:flowchart|graph)(?:\s+(TD|TB|BT|LR|RL))?\s*;?$/;
const ID = /^[\p{L}\p{N}_](?:[\p{L}\p{M}\p{N}_]|-(?![-.>])|\.(?![-.]))*/u;
const SHAPES = [["([", "])"], ["[[", "]]"], ["[(", ")]"], ["((", "))"], ["{{", "}}"], ["[/", "/]"], ["[", "]"], ["(", ")"], ["{", "}"], [">", "]"]] as const;
const MARK = /^:::([\w-]+)/;
const LINK = /^(<?)(-{2,}>|={2,}>|-\.+->|-{3,}(?![>ox]\s)|={3,}(?![>ox]\s)|-\.+-(?![>ox]))(?:\s*\|([^|]*)\|)?/;
const SPOKEN = [
  { open: /^--(?![->ox]\s|[->])/, close: /-{2,}>|-{3,}/, inner: "--" },
  { open: /^==(?![=>ox]\s|[=>])/, close: /={2,}>|={3,}/, inner: "==" },
  { open: /^-\.(?![-.])/, close: /\.+->|\.+-/, inner: ".-" },
] as const;
const LOOKS = /^(classDef|style|linkStyle|click|accTitle|accDescr)[\s:]/;
const MARKED = /^class\s+([^\s;,]+(?:\s*,\s*[^\s;,]+)*)\s+[^\s;,]+$/;
const NAMED: Record<string, string> = { quot: '"', amp: "&", lt: "<", gt: ">", apos: "'", nbsp: " " };

const clean = (text: string): string =>
  text
    .replace(/<\/?(?:b|i|u|em|strong|small|code)>/gi, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/(?:&#|#|&)(?:(\d{1,6})|([a-z]{2,4}));/g, (whole, code: string | undefined, name: string | undefined) => (code ? String.fromCodePoint(Math.min(Number(code), 0x10ffff)) : (NAMED[name ?? ""] ?? whole)))
    .trim();

type Link = { label: string; isDashed: boolean; tips: FlowEdge["tips"]; length: number };

function linkAt(text: string): Link | null {
  const plain = text.match(LINK);
  if (plain) {
    const [whole, back, line = "", label = ""] = plain;
    const hasTip = line.endsWith(">");
    if (back && !hasTip) return null;
    return { label: clean(label.replace(/^"(.*)"$/, "$1")), isDashed: line.startsWith("-."), tips: back ? "both" : hasTip ? "end" : "none", length: whole.length };
  }
  for (const { open, close, inner } of SPOKEN) {
    if (!open.test(text)) continue;
    const found = text.slice(2).match(close);
    const words = found ? text.slice(2, 2 + found.index!).trim() : "";
    if (!found || !words || words.includes(inner)) return null;
    return { label: clean(words.replace(/^"(.*)"$/, "$1")), isDashed: inner === ".-", tips: found[0].endsWith(">") ? "end" : "none", length: 2 + found.index! + found[0].length };
  }
  return null;
}

function wordsOf(said: string): { title: string; detail: string } {
  const [title = "", ...more] = said.trim().replace(/^"(.*)"$/s, "$1").replace(/^`(.*)`$/s, "$1").split(/[A-Za-z]:\\/.test(said) ? /<br\s*\/?>/i : /<br\s*\/?>|\\n/i).map(clean);
  return { title, detail: more.filter(Boolean).join(" ") };
}

function shapeAt(text: string): { said: string; isAsk: boolean; length: number } | null {
  for (const [open, close] of SHAPES) {
    if (!text.startsWith(open)) continue;
    const quoted = text.slice(open.length).match(/^\s*"[^"]*"\s*/)?.[0];
    if (quoted && !text.startsWith(close, open.length + quoted.length)) continue;
    const end = quoted ? open.length + quoted.length : text.indexOf(close, open.length);
    if (end > open.length) return { said: text.slice(open.length, end), isAsk: open === "{" || open === "{{", length: end + close.length };
  }
  return null;
}

class Reader {
  readonly nodes = new Map<string, FlowNode>();
  readonly edges: FlowEdge[] = [];

  private group(text: string): { ids: string[]; rest: string } | null {
    const ids: string[] = [];
    let rest = text;
    for (;;) {
      const id = rest.match(ID)?.[0];
      if (!id) return null;
      rest = rest.slice(id.length);
      const shape = shapeAt(rest);
      if (shape) rest = rest.slice(shape.length);
      else if (/^[[({]/.test(rest)) return null;
      const mark = rest.match(MARK);
      if (mark) rest = rest.slice(mark[0].length);
      const known = this.nodes.get(id);
      const words = shape ? wordsOf(shape.said) : known ?? { title: id, detail: "" };
      this.nodes.set(id, { id, title: words.title || id, detail: words.detail, kind: shape ? (shape.isAsk ? "ask" : "box") : (known?.kind ?? "box"), isKey: Boolean(mark) || (known?.isKey ?? false) });
      ids.push(id);
      const and = rest.match(/^\s*&\s*/);
      if (!and) return { ids, rest: rest.trimStart() };
      rest = rest.slice(and[0].length);
    }
  }

  statement(text: string): boolean {
    const first = this.group(text);
    if (!first) return false;
    let { ids: from, rest } = first;
    while (rest) {
      const link = linkAt(rest);
      const next = link && this.group(rest.slice(link.length).trimStart());
      if (!link || !next) return false;
      for (const a of from)
        for (const b of next.ids) {
          if (a === b) return false;
          this.edges.push({ from: a, to: b, label: link.label, isDashed: link.isDashed, tips: link.tips });
        }
      from = next.ids;
      rest = next.rest;
    }
    return true;
  }

  mark(ids: string): boolean {
    for (const id of ids.split(",").map((i) => i.trim())) {
      const node = this.nodes.get(id);
      if (!node) return false;
      this.nodes.set(id, { ...node, isKey: true });
    }
    return true;
  }
}

export function readFlow(text: string): FlowRead {
  const lines = text.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("%%"));
  const [first = "", ...rest] = lines;
  const head = first.match(HEAD);
  if (!head) return /^(flowchart|graph)\b/.test(first) ? { kind: "broken", line: first } : { kind: "other" };
  const reader = new Reader();
  const marks: string[] = [];
  for (const raw of rest) {
    const line = raw.replace(/;$/, "").trim();
    if (!line || LOOKS.test(line)) continue;
    const marked = line.match(MARKED);
    if (marked) marks.push(marked[1]!);
    else if (/^(subgraph|end|direction)\b/.test(line) || !reader.statement(line)) return { kind: "broken", line: raw };
  }
  for (const ids of marks) if (!reader.mark(ids)) return { kind: "broken", line: `class ${ids}` };
  if (!reader.nodes.size || reader.nodes.size > NODES_MAX || reader.edges.length > EDGES_MAX) return { kind: "broken", line: first };
  const dir = DIRS.find((d) => d === head[1]) ?? "TB";
  return { kind: "flow", flow: { dir, nodes: [...reader.nodes.values()], edges: reader.edges } };
}

export function sayFlow({ nodes, edges }: Flow): string {
  const nameOf = new Map(nodes.map((n) => [n.id, n.title]));
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  return [
    ...edges.map((e) => `${nameOf.get(e.from)}${e.label ? `, ${e.label},` : ""} to ${nameOf.get(e.to)}`),
    ...nodes.flatMap((n) => (n.detail ? [`${n.title}: ${n.detail}`] : linked.has(n.id) ? [] : [n.title])),
  ].join(". ");
}
