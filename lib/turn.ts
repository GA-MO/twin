export const SIDE = 24;
export const CELL = 228;
export const COLUMNS = 12;
export const SPAN = 76;
export const FALLEN = 2 * SIDE + 1;

type Point = readonly [number, number];
type Spot = readonly [number, number, number];

export type Turn = { eye: Spot; bend: number; camera: Spot | null; scale: number; floor: number; rise: number; fall: readonly [Point, Point]; roll: number };

const dot = (a: Spot, b: Spot) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = ([x, y, z]: Spot): Spot => {
  const far = Math.hypot(x, y, z);
  return [x / far, y / far, z / far];
};

function seen(spot: Spot, camera: Spot | null): Point {
  if (!camera) return [spot[0], -spot[1]];
  const ahead = unit([-camera[0], -camera[1], -camera[2]]);
  const right = unit([-ahead[2], 0, ahead[0]]);
  const up: Spot = [right[1] * ahead[2] - right[2] * ahead[1], right[2] * ahead[0] - right[0] * ahead[2], right[0] * ahead[1] - right[1] * ahead[0]];
  const to: Spot = [spot[0] - camera[0], spot[1] - camera[1], spot[2] - camera[2]];
  const far = dot(to, ahead);
  return [dot(to, right) / far, -dot(to, up) / far];
}

export type EyeMove = { x: number; y: number; narrow: number };

export function eyeMove({ eye: [gap, y, z], bend, camera, scale }: Turn, side: -1 | 1, degrees: number): EyeMove {
  const a = (degrees * Math.PI) / 180;
  const x = side * gap;
  const still = seen([x, y, z], camera);
  const turned = seen([Math.cos(a) * x + Math.sin(a) * z, y, Math.cos(a) * z - Math.sin(a) * x], camera);
  return { x: (turned[0] - still[0]) * scale, y: (turned[1] - still[1]) * scale, narrow: Math.max(0.25, Math.cos(a + side * bend) / Math.cos(bend)) };
}

export const pictureAt = (degrees: number): number => Math.max(0, Math.min(2 * SIDE, Math.round(degrees) + SIDE));
