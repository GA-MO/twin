export const LOOKS = ["bunny", "chick", "axolotl", "robot", "retro", "cloud", "flower", "ghost", "star", "fluffy", "jelly", "blocks", "glass", "candy"] as const;
export type FaceLook = (typeof LOOKS)[number];
export const DEFAULT_LOOK: FaceLook = "glass";
