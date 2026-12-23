import { createCamera, type View } from "./camera.ts";
import { pointAt, type ChatBox, chatPath, FACE, type JobPlace, jobPath, layout, type Layout, type Path, SUB_W, subPlaces, type SubPlace, subsHeight, subsWidth, YOU_R } from "./geometry.ts";
import { advance, changeKind, type Edge, goalLit, isMoving, type Kind, type Lanes, newEdge, nextLight } from "./lights.ts";
import { createPainter, isRippling } from "./paint.ts";

export type BoardSub = { key: string; kind: Kind; calls: number };
export type BoardJob = { key: string; kind: Kind; calls: number; subs: BoardSub[] };
export type BoardModel = { chats: { key: string; isAsking: boolean; jobs: BoardJob[] }[]; opened: string | null };
export type BoardEvents = { onZoom(percent: number): void; onCrowded(isCrowded: boolean): void; onAway(isAway: boolean): void; onUsed(): void };

type Body = { x: number; y: number; vx: number; vy: number; tx: number; ty: number };
type Place = { job: JobPlace; body: Body };
type Wanted = Pick<Edge, "key" | "chat" | "job" | "part" | "kind" | "calls">;

export const chatKey = (chat: string) => `chat:${chat}`;
export const helpedKey = (job: string) => `helped:${job}`;

const TOP = 126;
const FOOT = 70;
const HEAD_TOP = 72;
const SPRING = 2 / 0.17;
const FIRST = { edge: 0.15, lasts: 0.85 };
const HELPED_UP = 24;
const SUB_FIRST = { edge: 0.12, step: 0.03, lasts: 0.42 };

const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const settled = (b: Body) => b.x === b.tx && b.y === b.ty && !b.vx && !b.vy;

function spring(at: number, v: number, goal: number, dt: number): [number, number] {
  const x = SPRING * dt;
  const f = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const d = at - goal;
  const tmp = (v + SPRING * d) * dt;
  const next = goal + (d + tmp) * f;
  const speed = (v - SPRING * tmp) * f;
  return Math.abs(next - goal) < 0.05 && Math.abs(speed) < 1 ? [goal, 0] : [next, speed];
}

export function createBoard(root: HTMLElement, canvas: HTMLCanvasElement, world: HTMLElement, head: HTMLElement, events: BoardEvents) {
  const still = isStill();
  const size = { w: root.clientWidth, h: root.clientHeight };
  const camera = createCamera(size, still);
  const painter = createPainter(canvas);
  const chats = new Map<string, Body>();
  const jobs = new Map<string, Place>();
  const lanes: Lanes = new Map();
  let model: BoardModel = { chats: [], opened: null };
  let boxes: ChatBox[] = [];
  let plan: Layout = layout([], null, size.w);
  let edges: Edge[] = [];
  let paths = new Map<string, Path>();
  let subs: SubPlace[] = [];
  let subH = 60;
  let hover: string | null = null;
  let ripples: number[] = [];
  let clock = 0;
  let last = 0;
  let frame = 0;
  let sleep: ReturnType<typeof setTimeout> | undefined;
  let before: View | null = null;
  let isUsed = false;
  let isFirst = true;
  let shown = "";
  let isCrowded = false;
  let isAway = false;

  let nodes = new Map<string, HTMLElement>();
  let headSize = { w: 0, h: 0 };
  const placed = new WeakMap<HTMLElement, string>();
  const watcher = new ResizeObserver(() => (headSize = { w: head.offsetWidth, h: head.offsetHeight }));
  watcher.observe(head);

  const allJobs = () => model.chats.flatMap((c) => c.jobs);
  const openedJob = () => allJobs().find((j) => j.key === model.opened) ?? null;

  const fit = (): View => {
    const { left, right, bottom } = plan.bounds;
    const k = Math.max(0.3, Math.min(1, (size.w - 50) / (right - left), (size.h - TOP - FOOT) / (bottom + YOU_R)));
    return { k, x: size.w / 2 - ((left + right) / 2) * k, y: TOP + YOU_R * k + Math.max(0, size.h - TOP - FOOT - (bottom + YOU_R) * k) * 0.2 - (size.h >= 900 ? 15 : 0) };
  };

  const boxOf = (key: string) => {
    const chat = plan.chats.find((c) => chatKey(c.key) === key);
    const at = chat && chats.get(chat.key);
    if (chat && at) return { x: at.x - FACE / 2, y: at.y - FACE / 2, w: chat.w, h: chat.h };
    const p = jobs.get(key);
    return p ? { x: p.body.x - p.job.w / 2, y: p.body.y, w: p.job.w, h: p.job.h } : null;
  };

  const focusOnChat = (key: string) => (): View => {
    const box = boxOf(key);
    if (!box) return fit();
    const k = Math.min(1, (size.w - 80) / box.w, (size.h - 230) / box.h);
    return { k, x: size.w / 2 - (box.x + box.w / 2) * k, y: Math.max(200, (size.h - box.h * k) / 2) - box.y * k };
  };

  const focusOn = (key: string) => (): View => {
    if (key.startsWith(chatKey(""))) return focusOnChat(key)();
    const p = jobs.get(key);
    if (!p) return fit();
    const job = allJobs().find((j) => j.key === key);
    const count = key === model.opened ? (job?.subs.length ?? 0) : 0;
    const h = p.job.h + p.job.crewH + subsHeight(count, subH);
    const k = Math.min(1, (size.w - 80) / Math.max(p.job.w, subsWidth(count)), (size.h - 230) / h);
    const y = Math.max(150, Math.min(264, (size.h - h * k) / 2));
    return { k, x: size.w / 2 - p.job.x * k, y: y - p.job.y * k };
  };

  const measure = () => {
    boxes = model.chats.map((c) => ({
      key: c.key,
      w: nodes.get(`chat:${c.key}`)?.offsetWidth ?? 200,
      h: nodes.get(`chat:${c.key}`)?.offsetHeight ?? FACE,
      jobs: c.jobs.map((j) => {
        const e = nodes.get(j.key);
        const card = e?.querySelector<HTMLElement>(".card");
        const h = card?.offsetHeight ?? 160;
        return { key: j.key, w: card?.offsetWidth ?? 244, h, crewH: e ? e.offsetHeight - h : 0, subs: j.subs.map((s) => s.key), subH };
      }),
    }));
  };

  const settle = (map: Map<string, unknown>, keys: string[]) => {
    for (const k of map.keys()) if (!keys.includes(k)) map.delete(k);
  };

  const move = (b: Body | undefined, tx: number, ty: number): Body => {
    if (!b || still) return { x: tx, y: ty, vx: 0, vy: 0, tx, ty };
    b.tx = tx;
    b.ty = ty;
    return b;
  };

  const arrange = () => {
    plan = layout(boxes, model.opened, size.w);
    for (const c of plan.chats) chats.set(c.key, move(chats.get(c.key), c.x, c.y));
    for (const j of plan.jobs) jobs.set(j.key, { job: j, body: move(jobs.get(j.key)?.body, j.x, j.y) });
    settle(chats, plan.chats.map((c) => c.key));
    settle(jobs, plan.jobs.map((j) => j.key));
  };

  const rewire = () => {
    const wanted = model.chats.flatMap((c): Wanted[] => [
      ...(c.isAsking ? [{ key: chatKey(c.key), chat: c.key, job: chatKey(c.key), part: "chat" as const, kind: "ask" as const, calls: 0 }] : []),
      ...c.jobs.flatMap((j): Wanted[] => [
        { key: j.key, chat: c.key, job: j.key, part: "job", kind: j.kind, calls: j.calls },
        ...(j.key === model.opened ? j.subs.map((s): Wanted => ({ key: `${j.key}/${s.key}`, chat: c.key, job: j.key, part: "sub", kind: s.kind, calls: s.calls })) : []),
      ]),
    ]);
    const known = new Map(edges.map((e) => [e.key, e]));
    let newSubs = 0;
    edges = wanted.map((w) => {
      const e = known.get(w.key);
      if (!e) return w.part === "sub" ? newEdge(w, clock + SUB_FIRST.edge + newSubs++ * SUB_FIRST.step, SUB_FIRST.lasts, still) : newEdge(w, clock + (isFirst ? FIRST.edge : 0), FIRST.lasts, still);
      e.calls = w.calls;
      e.chat = w.chat;
      return e;
    });
    for (const w of wanted) changeKind(edges, edges.find((e) => e.key === w.key)!, w.kind, clock);
    if (still) for (const e of edges) e.pulses = [];
  };

  const trace = () => {
    paths = new Map();
    for (const c of model.chats) if (c.isAsking) paths.set(chatKey(c.key), chatPath(chats.get(c.key)!));
    plan.jobs.forEach((j) => {
      const chat = plan.chats[j.chat]!;
      const at = chats.get(chat.key)!;
      const body = jobs.get(j.key)!.body;
      const shift = j.gutter === null ? null : j.gutter + body.x - body.tx;
      paths.set(j.key, jobPath({ ...chat, x: at.x, y: at.y }, { x: body.x, y: body.y, port: j.port, gutter: shift }));
    });
    const job = openedJob();
    const place = job ? jobs.get(job.key) : undefined;
    subs = job && place ? subPlaces({ x: place.body.x, y: place.body.y, w: place.job.w, h: place.job.h }, job.subs.length, subH) : [];
    job?.subs.forEach((s, i) => paths.set(`${job.key}/${s.key}`, subs[i]!.path));
    for (const e of edges) e.length = paths.get(e.key)?.len ?? 1;
  };

  const place = () => {
    const { x, y, k } = camera.view;
    const s = `translate(${x}px,${y}px) scale(${k})`;
    if (s !== shown) {
      if (shown.split("scale")[1] !== s.split("scale")[1]) {
        events.onZoom(Math.round(k * 100));
        if (camera.isMoving) world.style.willChange = "transform";
      }
      shown = s;
      world.style.transform = s;
    }
    if (!camera.isMoving && world.style.willChange) world.style.willChange = "";
    const put = (key: string, px: number, py: number) => {
      const e = nodes.get(key);
      const to = `translate(${px}px,${py}px)`;
      if (!e || placed.get(e) === to) return;
      placed.set(e, to);
      e.style.transform = to;
    };
    for (const c of plan.chats) {
      const b = chats.get(c.key)!;
      put(`chat:${c.key}`, b.x - FACE / 2, b.y - FACE / 2);
    }
    for (const { job, body } of jobs.values()) {
      put(job.key, body.x - job.w / 2, body.y);
      const path = paths.get(job.key);
      if (path) put(helpedKey(job.key), ...pointAt(path, path.len - HELPED_UP));
    }
    const opened = openedJob();
    opened?.subs.forEach((q, i) => put(`${opened.key}/${q.key}`, subs[i]!.x, subs[i]!.y));
  };

  const watchHead = () => {
    const { x, y, k } = camera.view;
    const right = headSize.w + 14;
    const bottom = headSize.h + HEAD_TOP;
    const isUnder = (l: number, t: number, w: number, h: number) => {
      const a = x + l * k;
      const b = y + t * k;
      return a < right && a + w * k > 14 && b < bottom && b + h * k > HEAD_TOP;
    };
    const crowded =
      isUnder(-34, -34, 68, 68) ||
      plan.chats.some((c) => isUnder(chats.get(c.key)!.x - FACE / 2, c.y - FACE / 2, c.w, c.h)) ||
      [...jobs.values()].some((p) => isUnder(p.body.x - p.job.w / 2, p.body.y, p.job.w, p.job.h + p.job.crewH)) ||
      subs.some((s) => isUnder(s.x, s.y, SUB_W, subH));
    if (crowded !== isCrowded) events.onCrowded((isCrowded = crowded));
    const away = hidden() !== null;
    if (away !== isAway) events.onAway((isAway = away));
  };

  const hidden = (): string | null => {
    const { x, y, k } = camera.view;
    const asking = [...model.chats.flatMap((c) => (c.isAsking ? [chatKey(c.key)] : [])), ...allJobs().flatMap((j) => (j.kind === "ask" ? [j.key] : []))];
    for (const key of asking) {
      const box = boxOf(key)!;
      const l = x + box.x * k;
      const t = y + box.y * k;
      if (l < -40 || l + box.w * k > size.w + 40 || t < 0 || t + box.h * k > size.h + 60 || k < 0.55) return key;
    }
    return null;
  };

  const step = (dt: number) => {
    for (const b of [...chats.values(), ...[...jobs.values()].map((p) => p.body)]) {
      if (settled(b)) continue;
      [b.x, b.vx] = spring(b.x, b.vx, b.tx, dt);
      [b.y, b.vy] = spring(b.y, b.vy, b.ty, dt);
    }
    const arrived = advance(edges, lanes, clock, dt, { opened: model.opened, hover });
    for (let i = 0; i < arrived; i++) ripples.push(clock);
    ripples = ripples.filter((t) => isRippling(t, clock));
  };

  const isAwake = () =>
    camera.isMoving || ripples.length > 0 || [...chats.values(), ...[...jobs.values()].map((p) => p.body)].some((b) => !settled(b)) || (!still && isMoving(edges, { opened: model.opened, hover }));

  const hitSpan = (e: Edge): [number, number] => {
    if (e.part === "chat") return [-FACE / 2, FACE / 2];
    const job = e.part === "job" ? jobs.get(e.key)?.job : undefined;
    const half = (job?.w ?? SUB_W) / 2 - 14;
    return [-half - (job?.port ?? 0), half - (job?.port ?? 0)];
  };

  const paint = () => {
    trace();
    place();
    watchHead();
    if (still) for (const e of edges) e.lit = goalLit(e, model.opened, hover);
    painter.draw(camera.view, { edges, paths, ripples, clock, isStill: still, hitSpan });
  };

  const tick = (ms: number) => {
    const dt = Math.min(0.05, last ? (ms - last) / 1000 : 0.016);
    last = ms;
    clock += dt;
    if (!still) step(dt);
    camera.step(dt, clock);
    paint();
    if (isAwake()) return void (frame = requestAnimationFrame(tick));
    frame = 0;
    last = 0;
    const next = still ? null : nextLight(edges, lanes);
    if (next === null) return;
    const wait = Math.max(0, next - clock);
    const from = clock;
    sleep = setTimeout(() => {
      clock = from + wait;
      wake();
    }, wait * 1000);
  };

  const wake = () => {
    clearTimeout(sleep);
    if (!frame) frame = requestAnimationFrame(tick);
  };

  const used = () => {
    if (isUsed) return;
    isUsed = true;
    events.onUsed();
  };

  return {
    sync(next: BoardModel) {
      const was = model.opened;
      model = next;
      nodes = new Map([...world.querySelectorAll<HTMLElement>("[data-node]")].map((e) => [e.dataset["node"]!, e]));
      subH = world.querySelector<HTMLElement>("[data-sub]")?.offsetHeight ?? subH;
      measure();
      arrange();
      rewire();
      if (isFirst && model.chats.length) {
        camera.jump(fit());
        isFirst = false;
      } else if (was !== model.opened) {
        if (!was) before = camera.view;
        if (model.opened) camera.fly(focusOn(model.opened), clock);
        else {
          const back = before;
          camera.fly(back && isUsed ? () => back : fit, clock);
          before = null;
        }
      } else if (!isUsed && !model.opened) camera.fly(fit, clock);
      wake();
    },
    resize() {
      const wasFit = !isUsed && !camera.isMoving;
      size.w = root.clientWidth;
      size.h = root.clientHeight;
      painter.resize(size.w, size.h);
      arrange();
      if (model.opened) camera.fly(focusOn(model.opened), clock, 0.25);
      else if (wasFit) camera.jump(fit());
      wake();
    },
    hover(key: string | null) {
      if (hover === key) return;
      hover = key;
      wake();
    },
    home() {
      before = null;
      isUsed = false;
      camera.fly(fit, clock);
      wake();
    },
    show(key: string) {
      used();
      camera.fly(focusOn(key), clock);
      wake();
    },
    showWaiting() {
      const key = hidden();
      if (key) this.show(key);
    },
    zoomBy(factor: number, ax?: number, ay?: number) {
      used();
      camera.zoomTo(camera.goal * factor, ax, ay);
      wake();
    },
    hold: () => camera.hold(),
    drag(x: number, y: number, at: number) {
      used();
      camera.drag(x, y, at);
      wake();
    },
    release(at: number) {
      camera.release(at);
      wake();
    },
    pinch(scale: number, ax: number, ay: number, dx: number, dy: number) {
      used();
      camera.pinch(scale, ax, ay, dx, dy);
      wake();
    },
    isVisible(key: string) {
      const box = boxOf(key);
      if (!box) return true;
      const { x, y, k } = camera.view;
      const l = x + box.x * k;
      const t = y + box.y * k;
      return l > 0 && l + box.w * k < size.w && t > 60 && t + box.h * k < size.h;
    },
    destroy() {
      cancelAnimationFrame(frame);
      clearTimeout(sleep);
      watcher.disconnect();
      frame = -1;
    },
  };
}

export type Board = ReturnType<typeof createBoard>;
