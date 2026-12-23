export type Kind = "live" | "ask" | "held" | "done";
export type Pulse = { at: number; isUp: boolean; isStrong: boolean };
export type Part = "chat" | "job" | "sub";
export type Edge = {
  key: string;
  chat: string;
  job: string;
  part: Part;
  kind: Kind;
  calls: number;
  length: number;
  grow: number;
  growAt: number;
  growFor: number;
  pulses: Pulse[];
  next: number;
  hit: number;
  lit: number;
};

const SPEED = 230;
const REST = 0.7;
const ASK_EVERY = 5;
const HIT_FADE = 3.6;
const LIT_FADE = 11;

export type Random = () => number;
export type Lanes = Map<string, number>;

const every = (e: Edge) => (e.kind === "ask" ? ASK_EVERY : 12 / Math.sqrt(Math.max(2, e.calls)));
const isLit = (e: Edge) => e.kind === "live" || e.kind === "ask";

export const newEdge = (from: Pick<Edge, "key" | "chat" | "job" | "part" | "kind" | "calls">, growAt: number, growFor: number, isStill: boolean): Edge => ({
  ...from,
  length: 1,
  grow: isStill ? 1 : 0,
  growAt,
  growFor,
  pulses: [],
  next: 0,
  hit: 0,
  lit: 1,
});

export function goalLit(e: Edge, opened: string | null, hover: string | null): number {
  if (opened) return e.job === opened ? 1 : 0.4;
  return e.job === hover ? 1.5 : 1;
}

export function advance(edges: Edge[], lanes: Lanes, clock: number, dt: number, focus: { opened: string | null; hover: string | null }, random: Random = Math.random): number {
  let arrivedAtYou = 0;
  for (const e of edges) {
    e.lit += (goalLit(e, focus.opened, focus.hover) - e.lit) * (1 - Math.exp(-dt * LIT_FADE));
    e.hit *= Math.exp(-dt * HIT_FADE);
    if (e.grow < 1) {
      const g = Math.max(0, Math.min(1, (clock - e.growAt) / e.growFor));
      e.grow = g * g * (3 - 2 * g);
      e.next = clock + (e.kind === "ask" ? 0.2 : 0.3 + random() * 2);
      continue;
    }
    for (const p of e.pulses) {
      p.at += (SPEED * (p.isStrong ? 2 : 1) * dt) / e.length;
      if (p.at < 1) continue;
      if (p.isUp) arrivedAtYou++;
      else e.hit = 1;
    }
    e.pulses = e.pulses.filter((p) => p.at < 1);
  }
  send(edges, lanes, clock, focus.opened, random);
  return arrivedAtYou;
}

function send(edges: Edge[], lanes: Lanes, clock: number, opened: string | null, random: Random): void {
  for (const chat of new Set(edges.map((e) => e.chat))) {
    const mine = edges.filter((e) => e.chat === chat);
    if (mine.some((e) => e.pulses.length)) {
      lanes.set(chat, clock + REST);
      continue;
    }
    if (clock < (lanes.get(chat) ?? 0)) continue;
    const [due] = mine.filter((e) => e.grow === 1 && isLit(e) && clock >= e.next && (!opened || e.job === opened || e.kind === "ask")).sort((a, b) => a.next - b.next);
    if (!due) continue;
    due.pulses.push({ at: 0, isUp: due.kind === "ask", isStrong: false });
    due.next = clock + every(due) * (due.kind === "ask" ? 1 : 0.8 + random() * 0.4);
  }
}

export function changeKind(edges: Edge[], e: Edge, kind: Kind, clock: number): void {
  if (e.kind === kind) return;
  const wasAnswered = (e.kind === "ask" || e.kind === "held") && kind === "live";
  e.kind = kind;
  e.pulses = [];
  e.next = clock + (kind === "ask" ? 0.2 : 0.3);
  if (!wasAnswered || e.grow < 1) return;
  for (const other of edges) if (other.chat === e.chat) other.pulses = [];
  e.pulses = [{ at: 0, isUp: false, isStrong: true }];
}

export const isMoving = (edges: Edge[], focus: { opened: string | null; hover: string | null }) =>
  edges.some((e) => e.grow < 1 || e.pulses.length > 0 || e.hit > 0.02 || Math.abs(goalLit(e, focus.opened, focus.hover) - e.lit) > 0.004);

export const nextLight = (edges: Edge[], lanes: Lanes): number | null => {
  const times = edges.filter(isLit).map((e) => Math.max(e.next, lanes.get(e.chat) ?? 0));
  return times.length ? Math.min(...times) : null;
};
