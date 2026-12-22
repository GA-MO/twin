import { createContext, useContext } from "react";
import type { Me } from "../lib/web/types.ts";

export const MeContext = createContext<Me>({ name: "twin", folder: "", canAct: false, build: "" });
export const useMe = () => useContext(MeContext);

export const claudeLink = (folder: string, text: string) => `claude://code/new?folder=${encodeURIComponent(folder)}&q=${encodeURIComponent(text)}`;
