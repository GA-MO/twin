import { createContext, useContext } from "react";
import type { FaceLook } from "../lib/profile.ts";
import type { Me } from "../lib/web/types.ts";

export const MeContext = createContext<Me>({ name: "twin", folder: "", canAct: false, build: "", look: "glass" });
export const useMe = () => useContext(MeContext);

export type ChooseLook = (look: FaceLook) => Promise<string | null>;
export const ChooseLookContext = createContext<ChooseLook>(async () => null);
export const useChooseLook = () => useContext(ChooseLookContext);

export const chatLink = (desktopId: string) => `claude://code/continue?session=${encodeURIComponent(desktopId)}`;
export const claudeLink = (folder: string, text: string) => `claude://code/new?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(text)}`;
