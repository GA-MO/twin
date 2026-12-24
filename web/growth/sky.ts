import type { Lesson } from "../../lib/lessons.ts";
import type { View } from "../live/camera.ts";
import type { Path, Point } from "../live/geometry.ts";
import { timesSaid } from "./words.ts";

export const OUT = { x: 289, y: 258 };
export const IN = { x: 164, y: 146 };
export const CARD_W = 440;
const REACH = OUT.x + 104;
const RIM = 26;
const NAMED = [-2.52, -0.62, 0.1, 2.62, 3.2];
const GAPS = [
  [-2.25, -0.85],
  [0.42, 1.24],
  [1.9, 2.38],
] as const;
const MOST_LOOSE = 20;
const MOST_LEARNED = 40;
const FIRST_SLOT = -1.17;
const SLOTS = 5.48;
const WIDEST_SLOT = 0.36;

export type Spot = Point & { ring: "in" | "out"; hasName: boolean };
export type Size = { w: number; h: number };
export type Inset = { left: number; right: number; top: number; bottom: number; hasNames: boolean };

const on = (r: Point, a: number): Point => ({ x: Math.cos(a) * r.x, y: Math.sin(a) * r.y });

function looseAngle(i: number, count: number): number {
  let left = ((i + 0.5) / count) * GAPS.reduce((n, [a, b]) => n + b - a, 0);
  for (const [a, b] of GAPS) {
    if (left <= b - a) return a + left;
    left -= b - a;
  }
  return GAPS[2][1];
}

export function spotsOf(lessons: Lesson[], moving: string | null): Map<string, Spot> {
  const learned = lessons.filter((l) => l.isLearned).slice(0, MOST_LEARNED).reverse();
  const late = lessons.filter((l) => !l.isLearned).toSorted((a, b) => timesSaid(b) - timesSaid(a) || a.days - b.days || a.id.localeCompare(b.id));
  const loose = late.slice(NAMED.length, NAMED.length + MOST_LOOSE);
  const step = Math.min(WIDEST_SLOT, SLOTS / Math.max(1, learned.length - 1));
  const spots = new Map<string, Spot>();
  late.slice(0, NAMED.length).forEach((l, i) => spots.set(l.id, { ...on(OUT, NAMED[i] ?? 0), ring: "out", hasName: true }));
  loose.forEach((l, i) => spots.set(l.id, { ...on(OUT, looseAngle(i, loose.length)), ring: "out", hasName: false }));
  learned.forEach((l, i) => spots.set(l.id, l.id === moving ? { ...on(OUT, 0.34), ring: "out", hasName: false } : { ...slotAt(i, step), ring: "in", hasName: false }));
  return spots;
}

const slotAt = (i: number, step: number) => on(IN, FIRST_SLOT + i * step);

export function homeView(size: Size, inset: Inset): View {
  const w = inset.hasNames ? 968 : 2 * (OUT.x + RIM);
  const right = size.w - inset.right;
  const bottom = size.h - inset.bottom;
  const k = Math.max(0.3, Math.min(1.12, (right - inset.left) / w, (bottom - inset.top) / 580));
  return { k, x: (inset.left + right) / 2, y: (inset.top + bottom) / 2 + 4 };
}

export type CardPlace = { side: 1 | -1; x: number; y: number; port: Point };

export function cardPlace(dot: Point, height: number): CardPlace {
  const side = dot.x < -1 ? -1 : 1;
  const y = Math.max(-50, Math.min(50, dot.y * 0.3)) - height / 2;
  const port = Math.max(y + 36, Math.min(y + height - 36, dot.y));
  return { side, x: side > 0 ? REACH : -REACH - CARD_W, y, port: { x: side * REACH, y: port } };
}

export function openView(size: Size, { side, y }: CardPlace, height: number): View {
  const top = Math.min(y, -OUT.y - 24);
  const bottom = Math.max(y + height, OUT.y + 24);
  const from = 146;
  const to = size.h - 48;
  const k = Math.max(0.3, Math.min(1.1, (size.w - 64) / (OUT.x + RIM + REACH + CARD_W), (to - from) / (bottom - top)));
  return { k, x: size.w / 2 - side * ((REACH + CARD_W - OUT.x - RIM) / 2) * k, y: (from + to) / 2 - ((top + bottom) / 2) * k };
}

export function pathThrough(points: Point[]): Path {
  const s = [0];
  for (const [i, p] of points.entries()) {
    const before = points[i - 1];
    if (before) s.push((s.at(-1) ?? 0) + Math.hypot(p.x - before.x, p.y - before.y));
  }
  return { x: points.map((p) => p.x), y: points.map((p) => p.y), s, len: s.at(-1) ?? 0, top: 0, trunk: 0 };
}

const STEPS = 40;
const along = (at: (t: number) => Point) => pathThrough(Array.from({ length: STEPS + 1 }, (_, i) => at(i / STEPS)));

export const ringPath = () => pathThrough(Array.from({ length: 121 }, (_, i) => on(IN, -Math.PI / 2 + (i / 120) * Math.PI * 2)));

export function wirePath(a: Point, b: Point): Path {
  const d = (b.x - a.x) * 0.55;
  return along((t) => {
    const u = 1 - t;
    return { x: u ** 3 * a.x + 3 * u * u * t * (a.x + d) + 3 * u * t * t * (b.x - d) + t ** 3 * b.x, y: (u ** 3 + 3 * u * u * t) * a.y + (3 * u * t * t + t ** 3) * b.y };
  });
}

export function joinPath(a: Point, b: Point): Path {
  const mid = { x: (a.x + b.x) / 2 + 30, y: (a.y + b.y) / 2 + 60 };
  return along((t) => {
    const u = 1 - t;
    return { x: u * u * a.x + 2 * u * t * mid.x + t * t * b.x, y: u * u * a.y + 2 * u * t * mid.y + t * t * b.y };
  });
}
