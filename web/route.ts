import { createContext, useContext } from "react";
import type { Page } from "../lib/web/types.ts";

export type Go = (page: Page, query?: Record<string, string>) => void;
export const GoContext = createContext<Go>(() => {});
export const useGo = () => useContext(GoContext);
