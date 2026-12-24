import type { FaceLook } from "../../lib/looks.ts";
import { PLACES } from "./places.ts";

export type Who = "twin" | "worker" | "agent";
export type Mood = "look" | "work" | "ask" | "stuck" | "listen" | "quiet" | "done";

type FirstLook = "glass" | "candy";
type Pair = { name: string; helper: string; shine: string; skin: "fur" | "jelly" | "candy" | "blocks" };
type Point = readonly [number, number];
type EyeKind = "light" | "dark" | "glow" | "big";
type Place = { at: readonly [Point, Point]; w: number; h: number };
export type Body = Place & { src: string; lid: number; eyes: EyeKind; isFirst: boolean };

const PAIRS: Record<Exclude<FaceLook, FirstLook>, Pair> = {
  alpaca: { name: "Alpaca", helper: "Cactus", shine: "#ffd9b8", skin: "fur" },
  capybara: { name: "Capybara", helper: "Yuzu", shine: "#ffab4a", skin: "candy" },
  cat: { name: "Cat", helper: "Goldfish", shine: "#6fc3ff", skin: "candy" },
  onigiri: { name: "Onigiri", helper: "Sushi", shine: "#ffb59a", skin: "candy" },
  pudding: { name: "Pudding", helper: "Cherry", shine: "#ffc94a", skin: "candy" },
  whale: { name: "Whale", helper: "Puffer", shine: "#5fb0ff", skin: "candy" },
  axolotl: { name: "Axolotl", helper: "Octopus", shine: "#ff7fb0", skin: "jelly" },
  robot: { name: "Robot", helper: "Gear", shine: "#62aaff", skin: "candy" },
  kitty: { name: "Kitty", helper: "Kitten", shine: "#ff8fc4", skin: "candy" },
  retro: { name: "Retro", helper: "Battery", shine: "#3f9dff", skin: "candy" },
  cloud: { name: "Cloud", helper: "Drop", shine: "#8ed0ff", skin: "fur" },
  flower: { name: "Flower", helper: "Bee", shine: "#ff5fa8", skin: "candy" },
  ghost: { name: "Ghost", helper: "Pumpkin", shine: "#b9c6ff", skin: "jelly" },
  star: { name: "Star", helper: "Planet", shine: "#ffd447", skin: "jelly" },
  fluffy: { name: "Fluffy", helper: "Puff", shine: "#8a6cff", skin: "fur" },
  jelly: { name: "Jelly", helper: "Gummy", shine: "#8a6cff", skin: "jelly" },
  blocks: { name: "Blocks", helper: "Box", shine: "#4fb3ff", skin: "blocks" },
};

const TWIN_EYES: Partial<Record<FaceLook, EyeKind>> = { robot: "glow", kitty: "glow", cat: "big" };
const FIRST: Record<FirstLook, string> = { glass: "Glass", candy: "Candy" };
const TRIANGLE: Place & { lid: number } = { at: [[26.5, 39], [37.5, 39]], w: 3.2, h: 6.2, lid: 3 };
const ROUND: Place & { lid: number } = { at: [[23, 33], [41, 33]], w: 3.2, h: 6.2, lid: 4.5 };

const isFirst = (look: FaceLook): look is FirstLook => look in FIRST;

export const infoOf = (look: FaceLook): { name: string; helper: string | null; shine: string } =>
  isFirst(look) ? { name: FIRST[look], helper: null, shine: "#8a6cff" } : PAIRS[look];

function toneOf(who: Who, mood: Mood, isLow: boolean): string {
  if (isLow && who === "worker") return "amber";
  if (mood === "done") return "grey";
  if (who === "twin") return "rain";
  return who === "worker" && (mood === "ask" || mood === "stuck") ? "rain" : "live";
}

export function bodyOf(look: FaceLook, who: Who, mood: Mood, isLow: boolean): Body {
  if (isFirst(look)) {
    const src = `/faces/${look}-${who}-${toneOf(who, mood, isLow)}.webp`;
    return { ...(who === "twin" ? TRIANGLE : ROUND), src, eyes: look === "glass" ? "light" : "dark", isFirst: true };
  }
  const picture = who === "agent" ? (`sprout-${PAIRS[look].skin}` as const) : (`${look}-${who}` as const);
  const place = PLACES[picture];
  const eyes = (who === "twin" && TWIN_EYES[look]) || "dark";
  return { ...place, src: `/faces/${picture}.webp`, lid: place.w * (eyes === "big" ? 0.7 : 1.3), eyes, isFirst: false };
}
