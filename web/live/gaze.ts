import { useSyncExternalStore } from "react";

type Point = { x: number; y: number };
export type Gaze = Point | null;

const FULL_AT = 160;
const RESTS_AFTER = 1600;

const faces = new Map<HTMLElement, (to: Gaze) => void>();
const glances = new Map<HTMLElement, Point>();
const stillness = () => matchMedia("(prefers-reduced-motion: reduce)");
const isStill = () => stillness().matches;
const onStillness = (changed: () => void) => {
  const setting = stillness();
  setting.addEventListener("change", changed);
  return () => setting.removeEventListener("change", changed);
};
export const useStillness = (): boolean => useSyncExternalStore(onStillness, isStill);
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
  const turns = [...faces].map(([e, toward]) => {
    const at = glances.get(e) ?? mouse;
    if (!at || !canLook(e)) return { toward, to: null };
    const { left, top, width, height } = e.getBoundingClientRect();
    return { toward, to: gazeTo({ x: left + width / 2, y: top + height / 2 }, at) };
  });
  for (const { toward, to } of turns) toward(to);
}

export const moveEyes = (face: HTMLElement) => (to: Gaze) => {
  face.style.setProperty("--gx", `${to?.x ?? 0}`);
  face.style.setProperty("--gy", `${to?.y ?? 0}`);
  face.style.setProperty("--own", to ? "0" : "1");
};

function look(to: Gaze) {
  clearTimeout(rest);
  mouse = to;
  if (to) rest = setTimeout(() => look(null), RESTS_AFTER);
  frame ||= requestAnimationFrame(turn);
}

export function glance(face: HTMLElement, at: Gaze) {
  if (at && !isStill()) glances.set(face, at);
  else glances.delete(face);
  frame ||= requestAnimationFrame(turn);
}

const moved = (e: PointerEvent) => {
  if (e.pointerType === "mouse" && !isStill()) look({ x: e.clientX, y: e.clientY });
};
const left = () => look(null);

export function followMouse(face: HTMLElement, toward = moveEyes(face)): () => void {
  if (!faces.size) {
    addEventListener("pointermove", moved, { passive: true });
    document.documentElement.addEventListener("pointerleave", left);
  }
  faces.set(face, toward);
  if (mouse) frame ||= requestAnimationFrame(turn);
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
