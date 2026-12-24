import { createCamera, type View } from "../live/camera.ts";
import { glance } from "../live/gaze.ts";
import { type Path, type Point, pointAt } from "../live/geometry.ts";
import { advance, type Edge, isMoving, type Kind, type Lanes, newEdge, nextLight } from "../live/lights.ts";
import { createPainter } from "../live/paint.ts";
import { CARD_W, type CardPlace, cardPlace, homeView, type Inset, joinPath, openView, ringPath, type Spot, wirePath } from "./sky.ts";

type OrbitModel = { spots: Map<string, Spot>; opened: { id: string; kind: Kind } | null; pointed: string | null; moving: { id: string; to: Point } | null; hasLights: boolean };
type OrbitParts = { root: HTMLElement; canvas: HTMLCanvasElement; world: HTMLElement };

const RING = "ring";
const STORY = "story";
const MOVE = "move";
const OPEN_S = 0.6;
const JOIN_S = 0.95;
const JOIN_AFTER_MS = 3_600;
const BYE_MS = 160;
const NAMES_FROM = 0.7;
const DOT_GAP = 17;
const BADGE_GAP = 24;
const FLIGHT: KeyframeAnimationOptions = { duration: 520, easing: "cubic-bezier(.3,.7,.1,1)", fill: "both" };
const FLIGHT_SPREAD_MS = 90;
const LANDED_MS = 640;

const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const own = (e: Element) => e.getAnimations().filter((a) => !(a instanceof CSSTransition));

export function createOrbit({ root, canvas, world }: OrbitParts, insetOf: () => Inset, hasIntro: boolean, onJoined: () => void) {
  const still = isStill();
  const size = { w: root.clientWidth, h: root.clientHeight };
  const camera = createCamera(size, still);
  const painter = createPainter(canvas);
  const lanes: Lanes = new Map();
  const paths = new Map<string, Path>();
  let edges: Edge[] = [];
  let model: OrbitModel = { spots: new Map(), opened: null, pointed: null, moving: null, hasLights: true };
  let card: { node: HTMLElement; place: CardPlace; height: number; dot: Point } | null = null;
  let flight: { node: HTMLElement; at: number } | null = null;
  let clock = 0;
  let last = 0;
  let frame = 0;
  let sleep: ReturnType<typeof setTimeout> | undefined;
  let joining: ReturnType<typeof setTimeout> | undefined;
  let isFirst = true;

  const home = (): View => homeView(size, insetOf());
  const goal = (): View => (card ? openView(size, card.place, card.height) : home());
  const dotOf = (id: string) => world.querySelector<HTMLElement>(`[data-dot="${CSS.escape(id)}"]`);

  const wire = (key: string, path: Path, kind: Kind, growAt: number, growFor: number, calls = 2) => {
    const e = newEdge({ key, chat: key, job: key, part: "sub", kind, calls }, growAt, growFor, still);
    e.length = path.len;
    if (still) e.pulses = [];
    paths.set(key, path);
    edges = [...edges.filter((x) => x.key !== key), e];
  };
  const cut = (key: string) => {
    paths.delete(key);
    edges = edges.filter((e) => e.key !== key);
  };

  const look = () => {
    const face = world.querySelector<HTMLElement>(".face");
    if (!face) return;
    const { x, y, k } = camera.view;
    const box = root.getBoundingClientRect();
    const spot = model.pointed === null ? undefined : model.spots.get(model.pointed);
    const at = card ? { x: card.place.x + CARD_W / 2, y: card.place.y + 60 } : spot;
    glance(face, at ? { x: box.left + x + at.x * k, y: box.top + y + at.y * k } : null);
  };

  const settleCard = (): boolean => {
    const node = world.querySelector<HTMLElement>("[data-story]");
    const id = model.opened?.id;
    if (!node || !id || !model.opened) return false;
    const spot = model.spots.get(id);
    const dot = spot ?? { x: 0, y: 0 };
    const height = node.offsetHeight;
    const isNew = card?.node !== node;
    const hasMoved = !isNew && (card?.dot.x !== dot.x || card.dot.y !== dot.y);
    if (!isNew && !hasMoved && card?.height === height) return false;
    const place = cardPlace(dot, height);
    card = { node, place, height, dot: { x: dot.x, y: dot.y } };
    node.style.left = `${place.x}px`;
    node.style.top = `${place.y}px`;
    node.style.setProperty("--from", `${-place.side * 26}px`);
    const gap = spot ? (spot.hasName ? BADGE_GAP : DOT_GAP) : 78;
    const path = wirePath({ x: dot.x + place.side * gap, y: dot.y }, place.port);
    if (isNew) wire(STORY, path, model.opened.kind, clock + 0.08, 0.36);
    paths.set(STORY, path);
    for (const e of edges) if (e.key === STORY) e.length = path.len;
    return hasMoved;
  };

  const dropCard = () => {
    const node = card?.node;
    card = null;
    cut(STORY);
    if (!node || still) return;
    node.removeAttribute("data-story");
    node.classList.add("bye");
    node.inert = true;
    world.append(node);
    setTimeout(() => node.remove(), BYE_MS);
  };

  const join = () => {
    const { moving } = model;
    const node = moving && dotOf(moving.id);
    const from = moving && model.spots.get(moving.id);
    if (!moving) return;
    if (!node || !from) return onJoined();
    if (card) return void (joining = setTimeout(join, 1_500));
    wire(MOVE, joinPath(from, moving.to), "live", clock, JOIN_S);
    flight = { node, at: clock };
    wake();
  };

  const step = () => {
    if (!flight) return;
    const path = paths.get(MOVE);
    if (!path) return void (flight = null);
    const t = Math.min(1, (clock - flight.at) / JOIN_S);
    const [x, y] = pointAt(path, t * t * (3 - 2 * t) * path.len);
    flight.node.style.left = `${x}px`;
    flight.node.style.top = `${y}px`;
    if (t < 1) return;
    flight = null;
    cut(MOVE);
    onJoined();
  };

  const tick = (ms: number) => {
    const dt = Math.min(0.05, last ? (ms - last) / 1000 : 0.016);
    last = ms;
    clock += dt;
    const focus = { opened: model.opened ? STORY : null, hover: null };
    camera.step(dt, clock);
    if (!still) advance(edges, lanes, clock, dt, focus);
    step();
    if (camera.isMoving) look();
    const { x, y, k } = camera.view;
    world.style.transform = `translate(${x}px,${y}px) scale(${k})`;
    painter.draw(camera.view, { edges: model.hasLights ? edges : [], paths, ripples: [], clock, isStill: still, hitSpan: (e) => (e.key === STORY ? [-1, 14] : [0, 0]) });
    if (camera.isMoving || flight || (!still && model.hasLights && isMoving(edges, focus))) return void (frame = requestAnimationFrame(tick));
    look();
    frame = 0;
    last = 0;
    const next = still || !model.hasLights ? null : nextLight(edges, lanes);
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

  wire(RING, ringPath(), "live", hasIntro ? 0.2 : -1, 0.9, 3);

  return {
    sync(next: OrbitModel) {
      const was = model;
      model = next;
      if (was.opened?.id !== next.opened?.id && card) dropCard();
      const hasMoved = settleCard();
      if (isFirst) camera.jump(goal());
      else if (hasMoved || was.opened?.id !== next.opened?.id) camera.fly(goal, clock, OPEN_S);
      if (!next.moving) clearTimeout(joining);
      else if (was.moving?.id !== next.moving.id) {
        clearTimeout(joining);
        if (still) onJoined();
        else joining = setTimeout(join, JOIN_AFTER_MS);
      }
      isFirst = false;
      look();
      wake();
    },
    resize() {
      size.w = root.clientWidth;
      size.h = root.clientHeight;
      root.dataset["names"] = insetOf().hasNames && home().k >= NAMES_FROM ? "yes" : "no";
      painter.resize(size.w, size.h);
      camera.jump(goal());
      wake();
    },
    fly(isToList: boolean, rowOf: (id: string) => DOMRect | undefined) {
      if (still) return;
      const { x, y, k } = home();
      const box = root.getBoundingClientRect();
      for (const [id, spot] of model.spots) {
        const dot = dotOf(id);
        const row = rowOf(id);
        if (!dot || !row) continue;
        const there = { translate: `${(row.x + row.width / 2 - box.left - x) / k - spot.x}px ${(row.y + row.height / 2 - box.top - y) / k - spot.y}px` };
        const here = { translate: "0 0" };
        for (const a of own(dot)) a.cancel();
        dot.style.animation = "none";
        const flown = dot.animate(isToList ? [here, there] : [there, here], { ...FLIGHT, delay: Math.random() * FLIGHT_SPREAD_MS });
        if (!isToList) setTimeout(() => flown.cancel(), LANDED_MS);
      }
    },
    settle() {
      for (const dot of world.querySelectorAll("[data-dot]")) for (const a of own(dot)) a.cancel();
    },
    destroy() {
      cancelAnimationFrame(frame);
      clearTimeout(sleep);
      clearTimeout(joining);
      frame = -1;
    },
  };
}

export type Orbit = ReturnType<typeof createOrbit>;
