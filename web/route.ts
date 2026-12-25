import { createContext, useContext } from "react";
import { type Page, PAGES } from "../lib/web/types.ts";

export const ADD = "add";
export type Place = { page: Page } | { add: true } | { my: string; path: string };

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function placeOf(pathname: string): Place {
  const [, first, name, ...rest] = pathname.split("/");
  if (first === "my" && name) return { my: decoded(name), path: decoded(rest.join("/")) };
  if (first === ADD) return { add: true };
  return { page: PAGES.find((p) => first === p) ?? "live" };
}

export type Go = (page: Page | typeof ADD, query?: Record<string, string>) => void;
export type GoMy = (name: string, path?: string) => void;
export const GoContext = createContext<Go>(() => {});
export const useGo = () => useContext(GoContext);
export const GoMyContext = createContext<GoMy>(() => {});
export const useGoMy = () => useContext(GoMyContext);

export const myPath = (name: string, path = "") =>
  ["/my", name, ...path.split("/").filter((part) => part !== "." && part !== "..")].map((part, i) => (i ? encodeURIComponent(part) : part)).join("/").replace(/\/+$/, "");
