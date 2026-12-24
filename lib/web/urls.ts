import type { Media } from "./types.ts";

export const fileUrl = (note: string, { name, at }: Pick<Media, "name" | "at">, isSmall = false): string =>
  `/api/media/${[note, ...name.split("/")].map(encodeURIComponent).join("/")}?v=${at}${isSmall ? "&small" : ""}`;

export const sheetUrl = (note: string, { name, at }: Pick<Media, "name" | "at">): string => fileUrl(note, { name, at }).replace("/api/media/", "/api/sheet/");
