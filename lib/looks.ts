export const LOOKS = ["onigiri", "pudding", "whale", "axolotl", "robot", "kitty", "panda", "retro", "cloud", "flower", "ghost", "star", "fluffy", "jelly", "blocks", "glass", "candy"] as const;
export type FaceLook = (typeof LOOKS)[number];
export const DEFAULT_LOOK: FaceLook = "glass";
