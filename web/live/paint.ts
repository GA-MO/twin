import type { View } from "./camera.ts";
import { type Path, pointAt } from "./geometry.ts";
import type { Edge } from "./lights.ts";

const DOTS = 28;
const LIGHT_R = 115;
const RIPPLE_S = 0.9;

type Beam = { e: Edge; path: Path; s: number; isUp: boolean; rgb: string; a: number; big: number };
export type Scene = { edges: Edge[]; paths: Map<string, Path>; ripples: number[]; clock: number; isStill: boolean; hitSpan(e: Edge): [number, number] };

function sprite(rgb: string): HTMLCanvasElement {
  const e = document.createElement("canvas");
  e.width = e.height = 128;
  const g = e.getContext("2d")!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, a] of [[0, 0.8], [0.25, 0.26], [0.6, 0.06], [1, 0]] as const) r.addColorStop(at, `rgb(${rgb} / ${a})`);
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  return e;
}

const isQuietLine = (e: Edge) => e.kind === "done" || e.kind === "held";

export function createPainter(canvas: HTMLCanvasElement) {
  const c = canvas.getContext("2d")!;
  const token = (name: string) => {
    c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name);
    return [1, 3, 5].map((i) => parseInt(String(c.fillStyle).slice(i, i + 2), 16)).join(" ");
  };
  const BLUE = token("--live");
  const AMBER = token("--late");
  const GREY = token("--wire");
  const LIGHT = token("--light");
  const BLUE_CORE = token("--wire-live");
  const AMBER_CORE = token("--wire-late");
  const colour = (e: Edge) => (e.kind === "ask" ? AMBER : BLUE);
  const glow: Record<string, HTMLCanvasElement> = { [BLUE]: sprite(BLUE), [AMBER]: sprite(AMBER) };
  let w = 0;
  let h = 0;
  let dpr = 1;

  const line = (p: Path, a: number, b: number) => {
    const s0 = Math.max(0, Math.min(a, b));
    const s1 = Math.min(p.len, Math.max(a, b));
    c.beginPath();
    c.moveTo(...pointAt(p, s0));
    for (let i = 0; i < p.s.length; i++) if (p.s[i]! > s0 && p.s[i]! < s1) c.lineTo(p.x[i]!, p.y[i]!);
    c.lineTo(...pointAt(p, s1));
    c.stroke();
  };

  const grid = ({ x, y, k }: View) => {
    const g = (k < 0.6 ? DOTS * 2 : DOTS) * k;
    c.fillStyle = `rgb(${LIGHT} / .085)`;
    c.beginPath();
    for (let gx = ((x % g) + g) % g; gx < w; gx += g) for (let gy = ((y % g) + g) % g; gy < h; gy += g) c.rect(gx - 0.9, gy - 0.9, 1.8, 1.8);
    c.fill();
  };

  const beamsOf = (s: Scene): Beam[] =>
    s.edges.flatMap((e) => {
      const path = s.paths.get(e.key);
      if (!path) return [];
      const a = Math.min(1, e.lit);
      const rgb = colour(e);
      const out: Beam[] = e.pulses.map((p) => ({ e, path, s: (p.isUp ? 1 - p.at : p.at) * path.len, isUp: p.isUp, rgb, a: a * Math.min(1, p.at * 12), big: p.isStrong ? 1.7 : 1 }));
      if (e.grow > 0 && e.grow < 1 && !isQuietLine(e)) out.push({ e, path, s: e.grow * path.len, isUp: false, rgb, a, big: 1 });
      if (s.isStill && !isQuietLine(e)) for (const at of [0.3, 0.8]) out.push({ e, path, s: at * path.len, isUp: e.kind === "ask", rgb, a, big: 1 });
      return out;
    });

  const lightDots = (beams: Beam[], cell: number, z: number) => {
    const spots = new Map<string, { x: number; y: number; l: number; rgb: string }>();
    for (const b of beams) {
      const [px, py] = pointAt(b.path, b.s);
      for (let i = Math.ceil((px - LIGHT_R) / cell); i * cell < px + LIGHT_R; i++)
        for (let j = Math.ceil((py - LIGHT_R) / cell); j * cell < py + LIGHT_R; j++) {
          const l = (1 - Math.hypot(i * cell - px, j * cell - py) / LIGHT_R) * b.a;
          const id = `${i},${j}`;
          if (l > 0 && (spots.get(id)?.l ?? 0) < l) spots.set(id, { x: i * cell, y: j * cell, l, rgb: b.rgb });
        }
    }
    for (const s of spots.values()) {
      c.fillStyle = `rgb(${s.rgb} / ${s.l * 0.62})`;
      c.beginPath();
      c.arc(s.x, s.y, (1.05 + s.l * 0.7) * z, 0, 7);
      c.fill();
    }
  };

  const wire = (e: Edge, p: Path, from: number, to: number, z: number) => {
    const end = Math.min(to, e.grow * p.len);
    if (end <= from) return;
    if (isQuietLine(e)) {
      c.strokeStyle = `rgb(${GREY} / ${0.3 * Math.min(1.4, e.lit)})`;
      c.lineWidth = 1.3 * z;
      return line(p, from, end);
    }
    const isAsk = e.kind === "ask";
    c.strokeStyle = `rgb(${colour(e)} / ${(isAsk ? 0.08 : 0.06) * e.lit})`;
    c.lineWidth = 8 * z;
    line(p, from, end);
    c.strokeStyle = `rgb(${colour(e)} / ${Math.min(1, (isAsk ? 0.75 : 0.42) * e.lit)})`;
    c.lineWidth = (isAsk ? 1.9 : 1.5) * z;
    line(p, from, end);
  };

  const beam = (b: Beam, z: number) => {
    const tail = 110 * b.big;
    const dir = b.isUp ? 1 : -1;
    const [px, py] = pointAt(b.path, b.s);
    c.lineCap = "butt";
    for (const [width, alpha, n] of [[7, 0.03, 7], [2.3, 0.15, 14]] as const) {
      c.strokeStyle = `rgb(${b.rgb} / ${alpha * b.a})`;
      c.lineWidth = width * z;
      for (let i = 1; i <= n; i++) line(b.path, b.s, b.s + dir * tail * (i / n) ** 1.8);
    }
    const r = 24 * z * b.big;
    c.globalAlpha = b.a;
    c.drawImage(glow[b.rgb]!, px - r, py - r, r * 2, r * 2);
    c.fillStyle = `rgb(${b.rgb === AMBER ? AMBER_CORE : BLUE_CORE})`;
    c.beginPath();
    c.arc(px, py, 2.4 * z, 0, 7);
    c.fill();
    c.globalAlpha = 1;
  };

  const socket = (e: Edge, p: Path, z: number, [left, right]: [number, number]) => {
    if (e.hit <= 0.02 || e.grow < 1 || isQuietLine(e)) return;
    const rgb = colour(e);
    const [px, py] = pointAt(p, p.len);
    const m = Math.min(1, e.lit);
    const q = Math.max(-left, right) * (1 - e.hit ** 2) + 1;
    const g = c.createLinearGradient(px - q, 0, px + q, 0);
    g.addColorStop(0, `rgb(${rgb} / 0)`);
    g.addColorStop(0.5, `rgb(${rgb} / ${e.hit * m})`);
    g.addColorStop(1, `rgb(${rgb} / 0)`);
    c.fillStyle = g;
    c.fillRect(px + Math.max(-q, left), py - 1.6 * z, Math.min(q, right) + Math.min(q, -left), 2.4 * z);
    const r = 20 * z * (1 + e.hit);
    c.globalAlpha = e.hit * m * 0.7;
    c.drawImage(glow[rgb]!, px - r, py - r, r * 2, r * 2);
    c.globalAlpha = 1;
  };

  return {
    resize(width: number, height: number) {
      w = width;
      h = height;
      dpr = devicePixelRatio;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    },
    draw(view: View, s: Scene) {
      const z = 1 / Math.sqrt(view.k);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = "source-over";
      c.globalAlpha = 1;
      c.clearRect(0, 0, canvas.width, canvas.height);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      grid(view);
      c.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.x, dpr * view.y);
      const beams = beamsOf(s);
      lightDots(beams, view.k < 0.6 ? DOTS * 2 : DOTS, z);
      c.globalCompositeOperation = "lighter";
      c.lineJoin = "round";
      const wires = s.edges.flatMap((e) => {
        const path = s.paths.get(e.key);
        return path ? [{ e, path }] : [];
      });
      const asking = new Set(wires.filter((w) => w.e.part === "chat").map((w) => w.e.chat));
      for (const { e, path } of trunks(wires)) wire(e, path, asking.has(e.chat) ? path.top : 0, path.trunk, z);
      for (const { e, path } of wires) if (e.part === "chat") wire(e, path, 0, path.len, z);
      for (const { e, path } of wires) wire(e, path, path.trunk, path.len, z);
      for (const b of beams) beam(b, z);
      for (const { e, path } of wires) socket(e, path, z, s.hitSpan(e));
      for (const at of s.ripples) {
        const q = (s.clock - at) / RIPPLE_S;
        c.strokeStyle = `rgb(${LIGHT} / ${0.5 * (1 - q) ** 1.5})`;
        c.lineWidth = 1.6 * z;
        c.beginPath();
        c.arc(0, 0, 34 + (1 - (1 - q) ** 3) * 34, 0, 7);
        c.stroke();
      }
    },
  };
}

const RANK = { ask: 3, live: 2, held: 1, done: 0 };

export function trunks(wires: { e: Edge; path: Path }[]): { e: Edge; path: Path }[] {
  const best = new Map<string, { e: Edge; path: Path }>();
  for (const { e, path } of wires) {
    if (e.part !== "job") continue;
    const top = best.get(e.chat);
    const [strong, weak] = !top || RANK[e.kind] > RANK[top.e.kind] ? [{ e, path }, top] : [top, { e, path }];
    best.set(e.chat, { path: strong.path, e: { ...strong.e, lit: Math.max(strong.e.lit, weak?.e.lit ?? 0), grow: Math.max(strong.e.grow, weak?.e.grow ?? 0) } });
  }
  return [...best.values()];
}

export const isRippling = (at: number, clock: number) => clock - at < RIPPLE_S;
