import type { Mood } from "../../lib/looks.ts";
import { SIDE, SPAN } from "../../lib/turn.ts";
import { draw, type Drawing, type Pose, type TurningBody } from "./drawing.ts";
import { followMouse, type Gaze, moveEyes } from "./gaze.ts";
import { eyesOpen, eyeToward, leanOf, mouseTurn, SLEEP_TURN, turnToward, wander, workTurn } from "./motion.ts";
import { borrowSheet } from "./sheets.ts";

const PIXELS = Math.min(3, Math.max(2, devicePixelRatio));
const HALF_RATE_UNDER = 76;
const TICK_MS = 13;
const POKE_MS = 950;
const EYE_REACH = { side: 1.4, down: 1.8, up: 2.2 };
const PUPIL_REACH = { side: 1.66, down: 1.28 };
const PERCENT = 0.64;
const LIFT = 0.2;
const AHEAD: Pose = { degrees: 0, eyeX: 0, eyeY: 0, pupilX: 0, pupilY: 0, open: 1, lean: 0 };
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
  const { face, bob } = t;
  const mark = face.querySelector("i");
  for (const a of [...bob.getAnimations(), ...(mark?.getAnimations() ?? [])]) a.startTime = 0;
  t.isInStep = true;
}

const LISTEN_LEAN = (4 * Math.PI) / 180;

function reachOf({ gaze }: TurningBody) {
  return {
    side: gaze?.x === undefined ? EYE_REACH.side : Math.min(EYE_REACH.side, gaze.x * PERCENT),
    down: gaze?.y === undefined ? EYE_REACH.down : Math.min(EYE_REACH.down, gaze.y * PERCENT),
    up: gaze?.lift === undefined ? EYE_REACH.up : gaze.lift * LIFT,
  };
}

function eyesOf({ body, gazeX, gazeY, degrees }: Moving, seconds: number) {
  const reach = reachOf(body);
  return {
    eyeX: gazeX * reach.side,
    eyeY: gazeY * (gazeY < 0 ? reach.up : reach.down),
    pupilX: Math.max(-1, Math.min(1, gazeX + degrees / SIDE)) * PUPIL_REACH.side,
    pupilY: gazeY * PUPIL_REACH.down,
    open: eyesOpen(seconds),
  };
}

function poseAt(t: Moving, seconds: number, passed: number): Pose {
  const { mood, aim, isPoked, isCalm } = t;
  if (mood === "stuck" || mood === "quiet") return AHEAD;
  if (mood === "done") return { ...AHEAD, degrees: SLEEP_TURN };
  t.gazeX = eyeToward(t.gazeX, aim?.x ?? 0, passed);
  t.gazeY = eyeToward(t.gazeY, aim?.y ?? 0, passed);
  if (mood === "work") {
    t.degrees = workTurn(seconds);
    return { ...eyesOf(t, seconds), degrees: t.degrees, lean: 0 };
  }
  const own = isPoked || isCalm || mood === "ask" || mood === "listen" ? 0 : wander(seconds);
  const isFollowing = aim !== null && !isPoked && mood !== "ask";
  t.degrees = turnToward(t.degrees, isFollowing ? mouseTurn(aim.x) : own, passed, isFollowing);
  return { ...eyesOf(t, seconds), degrees: t.degrees, lean: leanOf(t.degrees) + (mood === "listen" ? LISTEN_LEAN : 0) };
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
    const isSmall = t.canvas.width < HALF_RATE_UNDER * PIXELS * (SPAN / 64);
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

export function hopWhenPressed(face: HTMLElement, mood: Mood, tell: (isHopping: boolean) => void = () => {}): () => void {
  if (mood !== "look" && mood !== "done") return () => {};
  let ends: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(ends);
    ends = undefined;
    delete face.dataset["poked"];
  };
  const start = () => {
    if (ends) return;
    face.dataset["poked"] = "yes";
    tell(true);
    ends = setTimeout(() => {
      stop();
      tell(false);
    }, POKE_MS);
  };
  face.addEventListener("pointerdown", start);
  return () => {
    stop();
    face.removeEventListener("pointerdown", start);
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
      const colors = getComputedStyle(face);
      const tones = { asleep: colors.getPropertyValue("--asleep-eye"), quiet: colors.getPropertyValue("--body") };
      const t: Moving = { ...given, tones, face, bob, canvas, pen, sheet, aim, gazeX: 0, gazeY: 0, degrees: 0, drawn: "", isPoked: false, isInStep: false };
      turning = t;
      all.set(canvas, t);
      sizes.observe(canvas);
      face.dataset["turns"] = "yes";
      const unpoke = hopWhenPressed(face, given.mood, (isHopping) => {
        t.isPoked = isHopping;
        t.isInStep &&= isHopping;
      });
      if (!isTicking) requestAnimationFrame(tick);
      isTicking = true;
      end = () => {
        unpoke();
        sizes.unobserve(canvas);
        all.delete(canvas);
      };
    },
    () => {
      if (!isOver) delete face.dataset["turns"];
    },
  );
  return () => {
    isOver = true;
    unfollow();
    end();
    done();
  };
}
