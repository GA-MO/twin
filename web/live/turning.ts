import type { Mood } from "../../lib/looks.ts";
import { SIDE, SPAN } from "../../lib/turn.ts";
import { draw, type Drawing, type Pose, type TurningBody } from "./drawing.ts";
import { followMouse, type Gaze, moveEyes } from "./gaze.ts";
import { drawnAt, eyesOpen, eyeToward, leanOf, mouseTurn, settle, SLEEP_TURN, turnToward, wander, workTurn } from "./motion.ts";
import { borrowSheet } from "./sheets.ts";

const PIXELS = Math.min(3, Math.max(2, devicePixelRatio));
const HALF_RATE_UNDER = 76;
const POKE_MS = 950;
const EYE_REACH = { side: 1.4, down: 1.8, up: 2.2 };
const PUPIL_REACH = { side: 1.66, down: 1.28 };
const PERCENT = 0.64;
const LIFT = 0.2;
const AHEAD: Pose = { degrees: 0, eyeX: 0, eyeY: 0, pupilX: 0, pupilY: 0, open: 1, lean: 0 };
const ASLEEP: Mood[] = ["quiet", "done"];

type Given = { body: TurningBody; mood: Mood; at: number; isCalm: boolean; isLow: boolean };
type Posture = { gazeX: number; gazeY: number; degrees: number };
type Moving = Given & Drawing & Posture & {
  face: HTMLElement;
  bob: HTMLElement;
  canvas: HTMLCanvasElement;
  aim: Gaze;
  offBeat: number | null;
  isInStep: boolean;
};

const all = new Map<HTMLCanvasElement, Moving>();
const postures = new WeakMap<HTMLCanvasElement, Posture>();
let isTicking = false;
let last = 0;
let due = 0;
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

const restingTurn = (mood: Mood) => (mood === "done" ? SLEEP_TURN : 0);

function poseAt(t: Moving, seconds: number, passed: number): Pose {
  const { mood, aim, isPoked, isCalm } = t;
  if (mood === "stuck") {
    t.degrees = 0;
    return AHEAD;
  }
  if (mood === "quiet" || mood === "done") {
    t.degrees = turnToward(t.degrees, restingTurn(mood), passed, false);
    return { ...AHEAD, degrees: t.degrees };
  }
  t.gazeX = eyeToward(t.gazeX, aim?.x ?? 0, passed);
  t.gazeY = eyeToward(t.gazeY, aim?.y ?? 0, passed);
  if (mood === "work") {
    t.offBeat = settle(t.offBeat ?? t.degrees - workTurn(seconds), 0, passed);
    t.degrees = workTurn(seconds) + t.offBeat;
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
  const drawn = drawnAt(now, due);
  if (drawn === null) return;
  due = drawn;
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
  const unpoke = hopWhenPressed(face, given.mood, (isHopping) => {
    if (!turning) return;
    turning.isPoked = isHopping;
    turning.isInStep &&= isHopping;
  });
  const letGo = () => {
    unfollow();
    unpoke();
  };
  if (!pen) return letGo;
  const { picture, done } = borrowSheet(given.body.turn.src);
  let end = () => {};
  let isOver = false;
  picture.then(
    (sheet) => {
      if (isOver) return;
      const colors = getComputedStyle(face);
      const tones = { asleep: colors.getPropertyValue("--asleep-eye"), quiet: colors.getPropertyValue("--body") };
      const t: Moving = { ...given, tones, face, bob, canvas, pen, sheet, aim, ...(postures.get(canvas) ?? { gazeX: 0, gazeY: 0, degrees: restingTurn(given.mood) }), offBeat: null, drawn: "", isPoked: "poked" in face.dataset, isInStep: false };
      turning = t;
      all.set(canvas, t);
      sizes.observe(canvas);
      canvas.oncontextrestored = () => void (t.drawn = "");
      face.dataset["turns"] = "yes";
      if (!isTicking) requestAnimationFrame(tick);
      isTicking = true;
      end = () => {
        postures.set(canvas, { gazeX: t.gazeX, gazeY: t.gazeY, degrees: t.degrees });
        canvas.oncontextrestored = null;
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
    letGo();
    end();
    done();
  };
}
