export const GAP = 18;
export const WIDE = 56;
export const CHAT_Y = 144;
export const CHAT_H = 44;
export const JOB_Y = 282;
export const YOU_R = 32;
export const SUB_W = 244;
export const SUB_GAP = 16;
export const SUB_COLS = 4;
export const SUB_TOP = 92;
export const SUB_ROW_GAP = 56;
export const ROW_GAP = 64;
const READABLE = 0.62;

export type Size = { w: number; h: number };
export type SubBox = { key: string };
export type JobBox = Size & { key: string; subs: string[]; subH: number };
export type ChatBox = { key: string; w: number; jobs: JobBox[] };
export type Point = { x: number; y: number };
export type JobPlace = Point & Size & { key: string; chat: number; index: number; count: number; gutter: number | null };
export type Layout = { chats: (Point & { key: string; w: number })[]; jobs: JobPlace[]; bounds: { left: number; right: number; bottom: number } };

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const chunk = <T,>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

export const subCols = (n: number) => Math.min(SUB_COLS, n);
export const subsWidth = (n: number) => subCols(n) * (SUB_W + SUB_GAP) - SUB_GAP;
export const subsHeight = (n: number, h: number) => (n ? SUB_TOP + Math.ceil(n / SUB_COLS) * (h + SUB_ROW_GAP) - SUB_ROW_GAP : 0);

const slot = (j: JobBox, opened: string | null) => (j.key === opened && j.subs.length ? Math.max(j.w, subsWidth(j.subs.length) + 2 * SUB_GAP) : j.w);
const rowWidth = (row: JobBox[], opened: string | null) => sum(row.map((j) => slot(j, opened))) + GAP * (row.length - 1);
const chatWidth = (chat: ChatBox, cols: number, opened: string | null) => Math.max(chat.w, ...chunk(chat.jobs, cols).map((r) => rowWidth(r, opened)));

export function columnsFor(chats: ChatBox[], width: number): number[] {
  const cols = chats.map((c) => Math.max(1, c.jobs.length));
  const total = () => sum(chats.map((c, i) => chatWidth(c, cols[i]!, null))) + WIDE * (chats.length - 1);
  while (total() * READABLE > width) {
    const widest = cols.indexOf(Math.max(...cols));
    if (cols[widest]! <= 1) break;
    cols[widest]!--;
  }
  return cols;
}

export function layout(chats: ChatBox[], opened: string | null, width: number): Layout {
  const cols = columnsFor(chats, width);
  const widths = chats.map((c, i) => chatWidth(c, cols[i]!, opened));
  let left = -(sum(widths) + WIDE * Math.max(0, chats.length - 1)) / 2;
  const out: Layout = { chats: [], jobs: [], bounds: { left: 0, right: 0, bottom: CHAT_Y + CHAT_H / 2 } };
  chats.forEach((chat, i) => {
    const mid = left + widths[i]! / 2;
    out.chats.push({ key: chat.key, x: mid, y: CHAT_Y, w: chat.w });
    let y = JOB_Y;
    const rows = chunk(chat.jobs, cols[i]!);
    rows.forEach((row, r) => {
      let x = mid - rowWidth(row, opened) / 2;
      let height = 0;
      row.forEach((job, k) => {
        const w = slot(job, opened);
        const cx = x + w / 2;
        out.jobs.push({ key: job.key, x: cx, y, w: job.w, h: job.h, chat: i, index: r * cols[i]! + k, count: chat.jobs.length, gutter: r === 0 ? null : cx - Math.max(...rows.map((other) => other[k]?.w ?? 0)) / 2 - GAP / 2 });
        height = Math.max(height, job.h + (job.key === opened ? subsHeight(job.subs.length, job.subH) : 0));
        x += w + GAP;
      });
      y += height + ROW_GAP;
    });
    out.bounds.bottom = Math.max(out.bounds.bottom, y - ROW_GAP);
    left += widths[i]! + WIDE;
  });
  out.bounds.left = Math.min(-YOU_R, ...out.chats.map((c) => c.x - c.w / 2), ...out.jobs.map((j) => j.x - j.w / 2));
  out.bounds.right = Math.max(YOU_R, ...out.chats.map((c) => c.x + c.w / 2), ...out.jobs.map((j) => j.x + j.w / 2));
  return out;
}

export type Path = { x: number[]; y: number[]; s: number[]; len: number };
const newPath = (): Path => ({ x: [], y: [], s: [], len: 0 });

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

export function jobPath(order: number, total: number, chat: Point & { w: number }, job: Point & { index: number; count: number; gutter: number | null }): Path {
  const from = spread(order, total, 6, YOU_R * 1.3);
  const cx = chat.x + spread(job.index, job.count, 9, chat.w - 44);
  const top = chat.y - CHAT_H / 2;
  const bottom = chat.y + CHAT_H / 2;
  const p = curve(curve(newPath(), from, YOU_R - 2, cx, top), cx, top, cx, bottom, 4);
  if (job.gutter === null) return curve(p, cx, bottom, job.x, job.y);
  const enter = JOB_Y - 6;
  const leave = job.y - ROW_GAP + 10;
  return curve(curve(curve(p, cx, bottom, job.gutter, enter), job.gutter, enter, job.gutter, leave, 8), job.gutter, leave, job.x, job.y);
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
