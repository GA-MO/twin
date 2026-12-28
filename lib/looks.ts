import { PLACES } from "./places.ts";
import type { Turn } from "./turn.ts";
import { TURNS } from "./turns.ts";

export type Point = readonly [number, number];
export type EyeKind = "light" | "dark" | "glow" | "big";
export type Skin = "fur" | "jelly" | "candy" | "blocks";
export type Who = "twin" | "worker" | "agent";
export type Mood = "look" | "work" | "ask" | "stuck" | "listen" | "quiet" | "done";
export type Gaze = { x?: number | undefined; y?: number | undefined; dx?: number | undefined; dy?: number | undefined; lift?: number | undefined };
export type EyeColors = { lit?: string | undefined; halo?: string | undefined };
export type Place = { at: readonly [Point, Point]; w: number; h: number };
export type Part = Place & { eyes: EyeKind; gaze?: Gaze | undefined; colors?: EyeColors | undefined };
export type Pictured = { name: string; helper: string; shine: string; skin: Skin; twin: Part; worker: Part; agent?: Part | undefined };
export type OwnLook = Pictured & { id: string; stamp: string };
export type Turning = { src: string; shape: Turn };
export type Body = Part & { src: string; lid: number; isFirst: boolean; turn: Turning | null };
export type Character = { id: string; name: string; helper: string | null; shine: string; isOwn: boolean; body(who: Who, mood: Mood, isLow?: boolean): Body };

const FIRST = ["glass", "candy"] as const;
type FirstLook = (typeof FIRST)[number];
const PAIRED = ["alpaca", "capybara", "cat", "onigiri", "pudding", "whale", "axolotl", "robot", "kitty", "retro", "cloud", "flower", "ghost", "star", "fluffy", "jelly", "blocks"] as const;
type PairedLook = (typeof PAIRED)[number];
export const LOOKS = [...PAIRED, ...FIRST] as const;
export type BuiltInLook = (typeof LOOKS)[number];
export const DEFAULT_LOOK: BuiltInLook = "glass";
export const LOOK_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const isBuiltIn = (id: string): id is BuiltInLook => LOOKS.some((l) => l === id);

type Eyes = Omit<Part, keyof Place | "eyes"> & { eyes?: EyeKind };
type Pair = { name: string; helper: string; shine: string; skin: Skin; twin?: Eyes; worker?: Eyes };

const PAIRS: Record<PairedLook, Pair> = {
  alpaca: { name: "Alpaca", helper: "Cactus", shine: "#ffd9b8", skin: "fur", twin: { gaze: { dx: 2, x: 2.6, y: 2, lift: 2 } } },
  capybara: { name: "Capybara", helper: "Yuzu", shine: "#ffab4a", skin: "candy", twin: { gaze: { dx: 2, x: 2.6, y: 2, lift: 2 } } },
  cat: { name: "Cat", helper: "Goldfish", shine: "#6fc3ff", skin: "candy", twin: { eyes: "big", gaze: { x: 1.2, y: 1, lift: 2.5 } } },
  onigiri: { name: "Onigiri", helper: "Sushi", shine: "#ffb59a", skin: "candy", worker: { gaze: { y: 2.5, lift: 2.5 } } },
  pudding: { name: "Pudding", helper: "Cherry", shine: "#ffc94a", skin: "candy" },
  whale: { name: "Whale", helper: "Puffer", shine: "#5fb0ff", skin: "candy" },
  axolotl: { name: "Axolotl", helper: "Octopus", shine: "#ff7fb0", skin: "jelly" },
  robot: { name: "Robot", helper: "Gear", shine: "#62aaff", skin: "candy", twin: { eyes: "glow" } },
  kitty: { name: "Kitty", helper: "Kitten", shine: "#ff8fc4", skin: "candy", twin: { eyes: "glow", colors: { lit: "#ff9fd0", halo: "#ff5fae" } } },
  retro: { name: "Retro", helper: "Battery", shine: "#3f9dff", skin: "candy", twin: { gaze: { dx: 1.6, dy: 1, x: 2, y: 1.6, lift: 1.8 } } },
  cloud: { name: "Cloud", helper: "Drop", shine: "#8ed0ff", skin: "fur" },
  flower: { name: "Flower", helper: "Bee", shine: "#ff5fa8", skin: "candy", twin: { gaze: { dx: 2, x: 2.6 } } },
  ghost: { name: "Ghost", helper: "Pumpkin", shine: "#b9c6ff", skin: "jelly" },
  star: { name: "Star", helper: "Planet", shine: "#ffd447", skin: "jelly" },
  fluffy: { name: "Fluffy", helper: "Puff", shine: "#8a6cff", skin: "fur" },
  jelly: { name: "Jelly", helper: "Gummy", shine: "#8a6cff", skin: "jelly" },
  blocks: { name: "Blocks", helper: "Box", shine: "#4fb3ff", skin: "blocks" },
};

const SHAPES: Record<string, Turn> = TURNS;
function turnOf(name: string): Turning | null {
  const shape = SHAPES[name];
  return shape ? { src: `/turns/${name}.webp`, shape } : null;
}

const FIRST_NAMES: Record<FirstLook, string> = { glass: "Glass", candy: "Candy" };
const TRIANGLE: Place & { lid: number } = { at: [[26.5, 39], [37.5, 39]], w: 3.2, h: 6.2, lid: 3 };
const ROUND: Place & { lid: number } = { at: [[23, 33], [41, 33]], w: 3.2, h: 6.2, lid: 4.5 };

const isFirst = (id: BuiltInLook): id is FirstLook => FIRST.some((f) => f === id);

function toneOf(who: Who, mood: Mood, isLow: boolean): string {
  if (isLow && who === "worker") return "amber";
  if (mood === "done") return "grey";
  if (who === "twin") return "rain";
  return who === "worker" && (mood === "ask" || mood === "stuck") ? "rain" : "live";
}

const bodyFrom = (part: Part, src: string, turn: Turning | null = null): Body => ({ ...part, src, turn, lid: part.w * (part.eyes === "big" ? 0.7 : 1.3), isFirst: false });

const firstLook = (id: FirstLook): Character => ({
  id,
  name: FIRST_NAMES[id],
  helper: null,
  shine: "#8a6cff",
  isOwn: false,
  body(who, mood, isLow = false) {
    const name = `${id}-${who}-${toneOf(who, mood, isLow)}`;
    return { ...(who === "twin" ? TRIANGLE : ROUND), src: `/faces/${name}.webp`, eyes: id === "glass" ? "light" : "dark", isFirst: true, turn: turnOf(name) };
  },
});

const sprout = (skin: Skin, turn: Turning | null = null): Body => bodyFrom({ ...PLACES[`sprout-${skin}`], eyes: "dark" }, `/faces/sprout-${skin}.webp`, turn);

function pairedLook(id: PairedLook): Character {
  const { name, helper, shine, skin, ...own } = PAIRS[id];
  return {
    id,
    name,
    helper,
    shine,
    isOwn: false,
    body: (who) => (who === "agent" ? sprout(skin, turnOf(`sprout-${skin}`)) : bodyFrom({ eyes: "dark", ...PLACES[`${id}-${who}`], ...own[who] }, `/faces/${id}-${who}.webp`, turnOf(`${id}-${who}`))),
  };
}

const ownCharacter = (look: OwnLook): Character => ({
  ...look,
  isOwn: true,
  body(who) {
    const part = look[who];
    return part ? bodyFrom(part, `/faces/own/${look.id}/${who}.webp?v=${look.stamp}`) : sprout(look.skin);
  },
});

export function faceOf(id: string, own: OwnLook[]): Character | null {
  const mine = own.find((l) => l.id === id);
  if (mine) return ownCharacter(mine);
  return isBuiltIn(id) ? (isFirst(id) ? firstLook(id) : pairedLook(id)) : null;
}
