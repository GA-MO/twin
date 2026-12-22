export type View = { x: number; y: number; k: number };
type Motion =
  | { t: "rest" }
  | { t: "drag"; px: number; py: number; vx: number; vy: number; at: number }
  | { t: "glide"; vx: number; vy: number }
  | { t: "zoom"; k: number; ax: number; ay: number }
  | { t: "fly"; from: View; to: () => View; at: number; lasts: number };

export const MIN_ZOOM = 0.3;
export const MAX_ZOOM = 1.8;
const GLIDE_FRICTION = 5;
const GLIDE_MAX = 2600;
const ZOOM_SPEED = 18;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const zoomed = (v: View, k: number, ax: number, ay: number): View => ({ k, x: ax - ((ax - v.x) * k) / v.k, y: ay - ((ay - v.y) * k) / v.k });

export function createCamera(size: { w: number; h: number }, isStill: boolean) {
  let view: View = { x: 0, y: 0, k: 1 };
  let motion: Motion = { t: "rest" };
  const center = (v: View) => ({ x: (size.w / 2 - v.x) / v.k, y: (size.h / 2 - v.y) / v.k });

  return {
    get view() {
      return view;
    },
    get isMoving() {
      return motion.t !== "rest" && motion.t !== "drag";
    },
    get goal() {
      return motion.t === "zoom" ? motion.k : view.k;
    },
    jump(to: View) {
      view = to;
      motion = { t: "rest" };
    },
    fly(to: () => View, clock: number, lasts = 0.55) {
      if (isStill) this.jump(to());
      else motion = { t: "fly", from: view, to, at: clock, lasts };
    },
    zoomTo(k: number, ax = size.w / 2, ay = size.h / 2) {
      const goal = clamp(k, MIN_ZOOM, MAX_ZOOM);
      if (isStill) this.jump(zoomed(view, goal, ax, ay));
      else motion = { t: "zoom", k: goal, ax, ay };
    },
    hold() {
      if (motion.t === "glide" || motion.t === "fly") motion = { t: "rest" };
    },
    drag(x: number, y: number, at: number) {
      if (motion.t !== "drag") return void (motion = { t: "drag", px: x, py: y, vx: 0, vy: 0, at });
      const dx = x - motion.px;
      const dy = y - motion.py;
      const dt = Math.max(1, at - motion.at) / 1000;
      view = { ...view, x: view.x + dx, y: view.y + dy };
      motion = { t: "drag", px: x, py: y, vx: motion.vx * 0.6 + (dx / dt) * 0.4, vy: motion.vy * 0.6 + (dy / dt) * 0.4, at };
    },
    release(at: number) {
      if (motion.t !== "drag") return;
      const glides = !isStill && at - motion.at < 60;
      motion = glides ? { t: "glide", vx: clamp(motion.vx, -GLIDE_MAX, GLIDE_MAX), vy: clamp(motion.vy, -GLIDE_MAX, GLIDE_MAX) } : { t: "rest" };
    },
    pinch(scale: number, ax: number, ay: number, dx: number, dy: number) {
      motion = { t: "rest" };
      view = zoomed({ ...view, x: view.x + dx, y: view.y + dy }, clamp(view.k * scale, MIN_ZOOM, MAX_ZOOM), ax, ay);
    },
    step(dt: number, clock: number) {
      if (motion.t === "glide") {
        view = { ...view, x: view.x + motion.vx * dt, y: view.y + motion.vy * dt };
        const f = Math.exp(-dt * GLIDE_FRICTION);
        motion = { t: "glide", vx: motion.vx * f, vy: motion.vy * f };
        if (Math.hypot(motion.vx, motion.vy) < 8) motion = { t: "rest" };
      } else if (motion.t === "zoom") {
        const near = view.k * (motion.k / view.k) ** (1 - Math.exp(-dt * ZOOM_SPEED));
        const k = Math.abs(near / motion.k - 1) < 0.001 ? motion.k : near;
        view = zoomed(view, k, motion.ax, motion.ay);
        if (k === motion.k) motion = { t: "rest" };
      } else if (motion.t === "fly") {
        const t = Math.min(1, (clock - motion.at) / motion.lasts);
        const e = 1 - (1 - t) ** 4;
        const to = motion.to();
        const k = motion.from.k + (to.k - motion.from.k) * e;
        const a = center(motion.from);
        const b = center(to);
        view = { k, x: size.w / 2 - (a.x + (b.x - a.x) * e) * k, y: size.h / 2 - (a.y + (b.y - a.y) * e) * k };
        if (t === 1) motion = { t: "rest" };
      }
    },
  };
}
