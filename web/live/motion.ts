import { SIDE } from "../../lib/turn.ts";

const HOP_S = 16 / 30;
const FRAME_MS = 1000 / 60;
const EARLY_MS = 2;
const AHEAD_MS = 1.5;
const WORK_TURN = 12;
const WORK_LATE_S = 0.05;
export const SLEEP_TURN = -8;

const WANDER: readonly (readonly [at: number, degrees: number])[] = [[0, 0], [1.1, 0], [1.8, -19.5], [3.1, -19.5], [4, 16.5], [5.5, 16.5], [6.2, 0], [7.4, 0]];
const WANDER_S = 7.4;
const BLINK_S = 4.3;
const BLINK_AT_S = 4.05;
const BLINK_LASTS_S = 0.25;

export function drawnAt(now: number, last: number): number | null {
  if (now - last < FRAME_MS - EARLY_MS) return null;
  return Math.max(now - FRAME_MS, Math.min(now + AHEAD_MS, last + FRAME_MS));
}

const ease = (t: number) => t * t * t * (t * (6 * t - 15) + 10);

export function wander(seconds: number): number {
  const t = seconds % WANDER_S;
  const next = WANDER.findIndex(([at]) => at >= t);
  const [from, to] = [WANDER[next - 1], WANDER[next]];
  return from && to ? from[1] + (to[1] - from[1]) * ease((t - from[0]) / (to[0] - from[0])) : 0;
}

export const workTurn = (seconds: number): number => WORK_TURN * Math.sin((Math.PI * (seconds - WORK_LATE_S)) / HOP_S);

export function eyesOpen(seconds: number): number {
  const into = (seconds % BLINK_S) - BLINK_AT_S;
  return into < 0 || into > BLINK_LASTS_S ? 1 : Math.max(0.12, Math.abs(into - BLINK_LASTS_S / 2) / (BLINK_LASTS_S / 2));
}

const near = (from: number, to: number, seconds: number, speed: number) => from + (to - from) * (1 - Math.exp(-seconds * speed));

const FOLLOW = 11;
const SETTLE = 22;
const FASTEST = 135;

export function turnToward(now: number, aim: number, seconds: number, isFollowing: boolean): number {
  const most = FASTEST * seconds;
  return now + Math.max(-most, Math.min(most, near(now, aim, seconds, isFollowing ? FOLLOW : SETTLE) - now));
}

export const settle = (now: number, aim: number, seconds: number): number => near(now, aim, seconds, SETTLE);

export const eyeToward = (now: number, aim: number, seconds: number): number => near(now, aim, seconds, 14);

export const mouseTurn = (x: number): number => x * SIDE;
export const leanOf = (degrees: number): number => ((degrees / SIDE) * 3 * Math.PI) / 180;
