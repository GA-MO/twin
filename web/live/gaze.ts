type Point = { x: number; y: number };

const FULL_AT = 160;
const RESTS_AFTER = 1600;

const faces = new Set<HTMLElement>();
const glances = new Map<HTMLElement, Point>();
const isStill = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let mouse: Point | null = null;
let frame = 0;
let rest: ReturnType<typeof setTimeout> | undefined;

export function gazeTo(face: Point, at: Point): Point {
  const dx = at.x - face.x;
  const dy = at.y - face.y;
  const reach = Math.max(FULL_AT, Math.hypot(dx, dy));
  return { x: dx / reach, y: dy / reach };
}

const canLook = (e: HTMLElement) => e.dataset["away"] !== "yes" && !e.closest(".dim");

function turn() {
  frame = 0;
  const turns = [...faces].map((e) => {
    const at = glances.get(e) ?? mouse;
    if (!at || !canLook(e)) return { e, to: null };
    const { left, top, width, height } = e.getBoundingClientRect();
    return { e, to: gazeTo({ x: left + width / 2, y: top + height / 2 }, at) };
  });
  for (const { e, to } of turns) {
    e.style.setProperty("--gx", `${to?.x ?? 0}`);
    e.style.setProperty("--gy", `${to?.y ?? 0}`);
    e.style.setProperty("--own", to ? "0" : "1");
  }
}

function look(to: Point | null) {
  clearTimeout(rest);
  mouse = to;
  if (to) rest = setTimeout(() => look(null), RESTS_AFTER);
  frame ||= requestAnimationFrame(turn);
}

export function glance(face: HTMLElement, at: Point | null) {
  if (at && !isStill()) glances.set(face, at);
  else glances.delete(face);
  frame ||= requestAnimationFrame(turn);
}

const moved = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && !isStill()) look({ x: e.clientX, y: e.clientY });
};
const left = () => look(null);

export function followMouse(face: HTMLElement): () => void {
  if (!faces.size) {
    addEventListener("pointermove", moved, { passive: true });
    document.documentElement.addEventListener("pointerleave", left);
  }
  faces.add(face);
  return () => {
    faces.delete(face);
    glances.delete(face);
    for (const name of ["--gx", "--gy", "--own"]) face.style.removeProperty(name);
    if (faces.size) return;
    removeEventListener("pointermove", moved);
    document.documentElement.removeEventListener("pointerleave", left);
    look(null);
  };
}
