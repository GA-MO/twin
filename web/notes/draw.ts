import { Graph, layout } from "@dagrejs/dagre";
import { type Flow, type FlowNode, sayFlow } from "../../lib/flow.ts";

const SVG = "http://www.w3.org/2000/svg";
const NARROW = 560;
const SMALLEST = 0.7;
const BEND = 14;

type Point = { x: number; y: number };

function shape(parent: Element, name: string, attributes: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
}

function part(name: "b" | "span" | "i" | "div", className: string, text = ""): HTMLElement {
  const e = document.createElement(name);
  e.className = className;
  e.textContent = text;
  return e;
}

function nodeOf(n: FlowNode): HTMLElement {
  const e = part("div", ["flow-node", n.kind === "ask" && "question", n.isKey && "noted"].filter(Boolean).join(" "));
  e.append(part("b", "", n.title));
  if (n.detail) e.append(part("span", "", n.detail));
  return e;
}

function towards(from: Point, to: Point): Point {
  const far = Math.hypot(to.x - from.x, to.y - from.y) || 1;
  const k = Math.min(BEND, far / 2) / far;
  return { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
}

function pathOf(points: Point[]): string {
  const at = ({ x, y }: Point) => `${x.toFixed(1)},${y.toFixed(1)}`;
  const bends = points.slice(1, -1).map((p, i) => `L${at(towards(p, points[i]!))}Q${at(p)} ${at(towards(p, points[i + 2]!))}`);
  return `M${at(points[0]!)}${bends.join("")}L${at(points.at(-1)!)}`;
}

function tip(svg: Element, from: Point, to: Point): void {
  const turn = (Math.atan2(to.y - from.y, to.x - from.x) * 180) / Math.PI;
  shape(svg, "path", { d: "M-7,-5L0,0L-7,5", transform: `translate(${to.x},${to.y}) rotate(${turn})` });
}

const DOWN = { TB: "TB", BT: "BT", LR: "TB", RL: "BT" } as const;

export function drawFlow(flow: Flow, room: HTMLElement): void {
  const { paddingLeft, paddingRight } = getComputedStyle(room);
  const width = room.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  const isNarrow = width < NARROW;
  const board = part("div", "flow-board");
  board.setAttribute("role", "img");
  board.setAttribute("aria-label", sayFlow(flow));
  room.replaceChildren(board);

  const graph = new Graph({ multigraph: true });
  graph.setGraph({ rankdir: isNarrow ? DOWN[flow.dir] : flow.dir, nodesep: isNarrow ? 22 : 40, ranksep: isNarrow ? 34 : 38, marginx: 2, marginy: 2 });
  const boxes = flow.nodes.map((n) => {
    const box = nodeOf(n);
    board.append(box);
    graph.setNode(n.id, { width: box.offsetWidth, height: box.offsetHeight });
    return { id: n.id, box };
  });
  const words = flow.edges.map((e, i) => {
    const said = e.label ? part("i", "flow-words", e.label) : null;
    if (said) board.append(said);
    graph.setEdge(e.from, e.to, { width: said ? said.offsetWidth + 10 : 0, height: said?.offsetHeight ?? 0, labelpos: "c" }, String(i));
    return said;
  });
  layout(graph);

  const size = graph.graph();
  const full = { width: Math.ceil(size.width ?? 0), height: Math.ceil(size.height ?? 0) };
  const put = (e: HTMLElement, { x, y }: Point) => {
    e.style.left = `${x - e.offsetWidth / 2}px`;
    e.style.top = `${y - e.offsetHeight / 2}px`;
  };
  for (const { id, box } of boxes) put(box, graph.node(id));

  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", String(full.width));
  svg.setAttribute("height", String(full.height));
  board.prepend(svg);
  flow.edges.forEach((e, i) => {
    const { points = [], x = 0, y = 0 } = graph.edge(e.from, e.to, String(i));
    const [before, end] = points.slice(-2);
    if (!before || !end) return;
    shape(svg, "path", { d: pathOf(points), ...(e.isDashed ? { "stroke-dasharray": "4 4" } : {}) });
    if (e.tips !== "none") tip(svg, before, end);
    if (e.tips === "both") tip(svg, points[1]!, points[0]!);
    const said = words[i];
    if (said) put(said, { x, y });
  });

  const scale = Math.max(SMALLEST, Math.min(1, width / full.width));
  const frame = part("div", "flow-frame");
  frame.style.width = `${full.width * scale}px`;
  frame.style.height = `${full.height * scale}px`;
  board.style.width = `${full.width}px`;
  board.style.height = `${full.height}px`;
  if (scale < 1) board.style.transform = `scale(${scale})`;
  frame.append(board);
  room.replaceChildren(frame);
  const first = boxes[0]?.box;
  if (first) room.scrollLeft = (first.offsetLeft + first.offsetWidth / 2) * scale - width / 2;
}
