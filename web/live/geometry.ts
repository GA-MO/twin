export const GAP = 18;
export const WIDE = 56;
export const FACE = 64;
export const PORT = 38;
export const CHAT_Y = 130;
export const JOB_Y = 240;
const UNDER_NAME = 7;
export const YOU_R = 28;
export const SUB_W = 244;
export const SUB_GAP = 16;
export const SUB_COLS = 4;
export const SUB_TOP = 92;
export const SUB_ROW_GAP = 56;
export const ROW_GAP = 64;
const READABLE = 0.62;

export type Size = { w: number; h: number };
export type SubBox = { key: string };
export type JobBox = Size & { key: string; crewH: number; subs: string[]; subH: number };
export type ChatBox = Size & { key: string; jobs: JobBox[] };
export type Point = { x: number; y: number };
export type ChatPlace = Point & Size & { key: string; rowY: number };
export type JobPlace = Point & Size & { key: string; chat: number; crewH: number; port: number; gutter: number | null };
export type Layout = { chats: ChatPlace[]; jobs: JobPlace[]; bounds: { left: number; right: number; bottom: number } };

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export const subCols = (n: number) => Math.min(SUB_COLS, n);
export const subsWidth = (n: number) => subCols(n) * (SUB_W + SUB_GAP) - SUB_GAP;
export const subsHeight = (n: number, h: number) => (n ? SUB_TOP + Math.ceil(n / SUB_COLS) * (h + SUB_ROW_GAP) - SUB_ROW_GAP : 0);

const below = (j: JobBox, opened: string | null) => (j.key === opened ? subsHeight(j.subs.length, j.subH) : j.crewH);
const slot = (j: JobBox, opened: string | null) => (j.key === opened && j.subs.length ? Math.max(j.w, subsWidth(j.subs.length) + 2 * SUB_GAP) : j.w);

type Column = { x: number; w: number };
type Grid = { rows: JobBox[][]; columns: Column[]; face: number; left: number; right: number };

function gridOf(chat: ChatBox, cols: number, opened: string | null): Grid {
  const rows = chunk(chat.jobs, cols);
  const columns: Column[] = [];
  for (let k = 0; k < (rows[0]?.length ?? 0); k++) {
    const before = columns[k - 1];
    columns.push({ x: before ? before.x + before.w + GAP : 0, w: Math.max(...rows.flatMap((r) => r.slice(k, k + 1)).map((j) => slot(j, opened))) });
  }
  const last = columns.at(-1);
  const width = last ? last.x + last.w : 0;
  const only = columns.length === 1 ? rows[0]?.[0] : undefined;
  const face = only ? (slot(only, opened) - only.w) / 2 + PORT : width / 2;
  return { rows, columns, face, left: Math.max(face, FACE / 2), right: Math.max(width - face, chat.w - FACE / 2) };
}

const span = (grids: Grid[]) => sum(grids.map((g) => g.left + g.right)) + WIDE * Math.max(0, grids.length - 1);

export function columnsFor(chats: ChatBox[], width: number): number[] {
  const cols = chats.map((c) => Math.max(1, c.jobs.length));
  while (span(chats.map((c, i) => gridOf(c, cols[i]!, null))) * READABLE > width) {
    const widest = cols.indexOf(Math.max(...cols));
    if (cols[widest]! <= 1) break;
    cols[widest]!--;
  }
  return cols;
}

export function layout(chats: ChatBox[], opened: string | null, width: number): Layout {
  const cols = columnsFor(chats, width);
  const grids = chats.map((c, i) => gridOf(c, cols[i]!, opened));
  let left = -span(grids) / 2;
  const tallest = Math.max(FACE, ...chats.map((c) => c.h));
  const rowY = JOB_Y + tallest - FACE;
  const out: Layout = { chats: [], jobs: [], bounds: { left: 0, right: 0, bottom: CHAT_Y - FACE / 2 + tallest } };
  chats.forEach((chat, i) => {
    const grid = grids[i]!;
    const x = left + grid.left;
    const start = x - grid.face;
    out.chats.push({ key: chat.key, x, y: CHAT_Y, w: chat.w, h: chat.h, rowY });
    let y = rowY;
    grid.rows.forEach((row, r) => {
      row.forEach((job, k) => {
        const column = grid.columns[k]!;
        const from = start + column.x + (slot(job, opened) - job.w) / 2;
        out.jobs.push({ key: job.key, x: from + job.w / 2, y, w: job.w, h: job.h, chat: i, crewH: job.key === opened ? 0 : job.crewH, port: PORT - job.w / 2, gutter: r === 0 ? null : start + column.x - GAP / 2 });
      });
      y += Math.max(...row.map((j) => j.h + below(j, opened))) + ROW_GAP;
    });
    out.bounds.bottom = Math.max(out.bounds.bottom, y - ROW_GAP);
    left += grid.left + grid.right + WIDE;
  });
  out.bounds.left = Math.min(-YOU_R, ...out.chats.map((c) => c.x - FACE / 2), ...out.jobs.map((j) => j.x - j.w / 2));
  out.bounds.right = Math.max(YOU_R, ...out.chats.map((c) => c.x - FACE / 2 + c.w), ...out.jobs.map((j) => j.x + j.w / 2));
  return out;
}

export type Path = { x: number[]; y: number[]; s: number[]; len: number; top: number; trunk: number };
const newPath = (): Path => ({ x: [], y: [], s: [], len: 0, top: 0, trunk: 0 });

function curve(p: Path, x0: number, y0: number, x1: number, y1: number, n = 36): Path {
  const m = (y0 + y1) / 2;
  for (let i = p.x.length ? 1 : 0; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    const a = u * u * u + 3 * u * u * t;
    const x = a * x0 + (1 - a) * x1;
    const y = u * u * u * y0 + 3 * u * t * m + t * t * t * y1;
    const q = p.x.length - 1;
    p.s.push(q < 0 ? 0 : p.s[q]! + Math.hypot(x - p.x[q]!, y - p.y[q]!));
    p.x.push(x);
    p.y.push(y);
  }
  p.len = p.s[p.s.length - 1]!;
  return p;
}

const spread = (i: number, n: number, step: number, room: number) => (i - (n - 1) / 2) * (n > 1 ? Math.min(step, room / (n - 1)) : 0);

export function chatPath(chat: Point): Path {
  const p = curve(newPath(), 0, YOU_R - 2, chat.x, chat.y - FACE / 2 + 2);
  p.top = p.trunk = p.len;
  return p;
}

export function jobPath(chat: Point & { h: number; rowY: number }, job: Point & { port: number; gutter: number | null }): Path {
  const top = chat.y - FACE / 2 + 2;
  const out = chat.y - FACE / 2 + Math.max(FACE, chat.h) - UNDER_NAME;
  const end = job.x + job.port;
  const p = curve(chatPath(chat), chat.x, top, chat.x, out, 4);
  p.trunk = p.len;
  if (job.gutter === null) return curve(p, chat.x, out, end, job.y);
  const enter = chat.rowY - 6;
  const leave = job.y - ROW_GAP + 10;
  return curve(curve(curve(p, chat.x, out, job.gutter, enter), job.gutter, enter, job.gutter, leave, 8), job.gutter, leave, end, job.y);
}

export type SubPlace = Point & { path: Path };

export function subPlaces(job: Point & Size, count: number, subH: number): SubPlace[] {
  const y = job.y + job.h;
  const width = subsWidth(count);
  const lane = (i: number) => (i % SUB_COLS) * 100 + (i < SUB_COLS ? 50 : Math.floor(i / SUB_COLS));
  const lanes = Array.from({ length: count }, (_, i) => lane(i)).sort((a, b) => a - b);
  return Array.from({ length: count }, (_, i) => {
    const col = i % SUB_COLS;
    const row = Math.floor(i / SUB_COLS);
    const left = job.x - width / 2 + col * (SUB_W + SUB_GAP);
    const top = y + SUB_TOP + row * (subH + SUB_ROW_GAP);
    const from = job.x + spread(lanes.indexOf(lane(i)), count, 4, job.w - 40);
    const mid = left + SUB_W / 2;
    if (!row) return { x: left, y: top, path: curve(newPath(), from, y, mid, top) };
    const gutter = left - SUB_GAP / 2 + (row - 2) * 3;
    const enter = y + SUB_TOP - 4;
    const leave = top - SUB_ROW_GAP + 4;
    return { x: left, y: top, path: curve(curve(curve(newPath(), from, y, gutter, enter), gutter, enter, gutter, leave, 6), gutter, leave, mid, top) };
  });
}

export function pointAt(p: Path, s: number): [number, number] {
  let a = 0;
  let b = p.s.length - 1;
  const v = Math.max(0, Math.min(p.len, s));
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (p.s[m]! <= v) a = m;
    else b = m;
  }
  const f = (v - p.s[a]!) / (p.s[b]! - p.s[a]! || 1);
  return [p.x[a]! + (p.x[b]! - p.x[a]!) * f, p.y[a]! + (p.y[b]! - p.y[a]!) * f];
}
