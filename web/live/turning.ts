import type { Mood } from "../../lib/looks.ts";
import { draw, type Drawing, type Pose, type TurningBody } from "./drawing.ts";
import { followMouse, type Gaze, moveEyes } from "./gaze.ts";
import { eyesOpen, eyeToward, leanOf, mouseTurn, SLEEP_TURN, turnToward, wander, workTurn } from "./motion.ts";
import { borrowSheet } from "./sheets.ts";

const PIXELS = Math.min(3, Math.max(2, devicePixelRatio));
const HALF_RATE_UNDER = 90;
const TICK_MS = 13;
const POKE_MS = 950;
const EYE_REACH = { side: 1.4, down: 1.8, up: 2.2 };
const LIFT = 0.2;
const ASLEEP: Mood[] = ["quiet", "done"];

type Given = { body: TurningBody; mood: Mood; at: number; isCalm: boolean; isLow: boolean };
type Moving = Given & Drawing & {
  face: HTMLElement;
  bob: HTMLElement;
  canvas: HTMLCanvasElement;
  aim: Gaze;
  gazeX: number;
  gazeY: number;
  degrees: number;
  isInStep: boolean;
};

const all = new Map<HTMLCanvasElement, Moving>();
let isTicking = false;
let last = 0;
let beat = 0;

function sync(t: Moving) {
  const { face, bob, at } = t;
  const mark = face.querySelector("i");
  for (const a of [...bob.getAnimations(), ...(mark?.getAnimations() ?? [])]) a.startTime = -at * 1000;
  t.isInStep = true;
}

const LISTEN_LEAN = (4 * Math.PI) / 180;

function poseAt(t: Moving, seconds: number, passed: number): Pose {
  const { mood, aim, isPoked, isCalm } = t;
  if (mood === "stuck" || mood === "quiet") return { degrees: 0, eyeX: 0, eyeY: 0, open: 1, lean: 0 };
  if (mood === "done") return { degrees: SLEEP_TURN, eyeX: 0, eyeY: 0, open: 1, lean: 0 };
  t.gazeX = eyeToward(t.gazeX, aim?.x ?? 0, passed);
  t.gazeY = eyeToward(t.gazeY, aim?.y ?? 0, passed);
  const eyes = { eyeX: t.gazeX * EYE_REACH.side, eyeY: t.gazeY * (t.gazeY < 0 ? (t.body.gaze?.lift === undefined ? EYE_REACH.up : t.body.gaze.lift * LIFT) : EYE_REACH.down), open: eyesOpen(seconds) };
  if (mood === "work") {
    t.degrees = workTurn(seconds);
    return { ...eyes, degrees: t.degrees, lean: 0 };
  }
  const own = isPoked || isCalm || mood === "ask" || mood === "listen" ? 0 : wander(seconds);
  const isFollowing = aim !== null && !isPoked && mood !== "ask";
  t.degrees = turnToward(t.degrees, isFollowing ? mouseTurn(aim.x) : own, passed, isFollowing);
  return { ...eyes, degrees: t.degrees, lean: leanOf(t.degrees) + (mood === "listen" ? LISTEN_LEAN : 0) };
}

const isAway = (face: HTMLElement) => face.dataset["away"] === "yes" || face.closest(".dim") !== null;

function tick() {
  isTicking = all.size > 0;
  if (!isTicking) return;
  requestAnimationFrame(tick);
  const now = Number(document.timeline.currentTime ?? 0);
  if (now - last < TICK_MS) return;
  const passed = Math.min(100, now - last) / 1000;
  last = now;
  beat++;
  let i = 0;
  for (const t of all.values()) {
    i++;
    if (isAway(t.face)) {
      t.isInStep = false;
      continue;
    }
    if (!t.isInStep) sync(t);
    const isSmall = t.canvas.width < HALF_RATE_UNDER * PIXELS;
    if (isSmall && (beat + i) % 2) continue;
    draw(t, poseAt(t, now / 1000 + t.at, isSmall ? passed * 2 : passed));
  }
}

const sizes = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const t = target instanceof HTMLCanvasElement ? all.get(target) : undefined;
    if (!t) continue;
    const size = Math.round(contentRect.width * PIXELS);
    if (!size) continue;
    if (size !== t.canvas.width) {
      t.canvas.width = t.canvas.height = size;
      t.drawn = "";
    }
    draw(t, poseAt(t, Number(document.timeline.currentTime ?? 0) / 1000 + t.at, 0));
  }
});

function poke(t: Moving): () => void {
  let ends: ReturnType<typeof setTimeout> | undefined;
  const start = () => {
    if (t.isPoked) return;
    t.isPoked = true;
    t.face.dataset["poked"] = "yes";
    ends = setTimeout(() => {
      t.isPoked = false;
      delete t.face.dataset["poked"];
      t.isInStep = false;
    }, POKE_MS);
  };
  if (t.mood === "look" || t.mood === "done") t.face.addEventListener("pointerdown", start);
  return () => {
    clearTimeout(ends);
    delete t.face.dataset["poked"];
    t.face.removeEventListener("pointerdown", start);
  };
}

export function turnFace(face: HTMLElement, bob: HTMLElement, canvas: HTMLCanvasElement, given: Given): () => void {
  const pen = canvas.getContext("2d");
  let turning: Moving | null = null;
  let aim: Gaze = null;
  const eyes = moveEyes(face);
  const unfollow = ASLEEP.includes(given.mood)
    ? () => {}
    : followMouse(face, (to) => {
        aim = to;
        if (turning) turning.aim = to;
        else eyes(to);
      });
  if (!pen) return unfollow;
  const { picture, done } = borrowSheet(given.body.turn.src);
  let end = () => {};
  let isOver = false;
  picture.then(
    (sheet) => {
      if (isOver) return;
      const t: Moving = { ...given, face, bob, canvas, pen, sheet, aim, gazeX: 0, gazeY: 0, degrees: 0, drawn: "", isPoked: false, isInStep: false };
      turning = t;
      all.set(canvas, t);
      sizes.observe(canvas);
      face.dataset["turns"] = "yes";
      const unpoke = poke(t);
      if (!isTicking) requestAnimationFrame(tick);
      isTicking = true;
      end = () => {
        unpoke();
        sizes.unobserve(canvas);
        all.delete(canvas);
        delete face.dataset["turns"];
      };
    },
    () => {},
  );
  return () => {
    isOver = true;
    unfollow();
    end();
    done();
  };
}
