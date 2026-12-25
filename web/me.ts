import { createContext, useContext } from "react";
import { type Character, DEFAULT_LOOK, faceOf, type OwnLook } from "../lib/looks.ts";
import type { Me } from "../lib/web/types.ts";

export const NOBODY: Me = { name: "twin", lang: "en", version: "", folder: "", canAct: false, build: "", look: DEFAULT_LOOK, looks: [], mods: { at: "", tabs: [], asks: [], buttons: [] } };
export const MeContext = createContext<Me>(NOBODY);
export const useMe = () => useContext(MeContext);

export function characterOf(id: string, own: OwnLook[]): Character {
  const found = faceOf(id, own) ?? faceOf(DEFAULT_LOOK, own);
  if (!found) throw new Error(`no character ${id}`);
  return found;
}

export function useCharacter(only?: string): Character {
  const { look, looks } = useMe();
  return characterOf(only ?? look, looks);
}

export type ChooseLook = (look: string) => Promise<string | null>;
export const ChooseLookContext = createContext<ChooseLook>(async () => null);
export const useChooseLook = () => useContext(ChooseLookContext);

export const chatLink = (desktopId: string) => `claude://code/continue?session=${encodeURIComponent(desktopId)}`;
export const claudeLink = (folder: string, text: string) => `claude://code/new?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(text)}`;
