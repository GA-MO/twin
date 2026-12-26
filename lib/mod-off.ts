import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { isHeading, pageDir, pageNamed } from "./mods.ts";
import { getStored } from "./store.ts";
import { ARRANGED } from "./store-value.ts";

const Saved = z.object({ off: z.array(z.string()) });

function sides(page: string): { on: string[]; off: string[] } {
  const widgets = (pageNamed(page)?.manifest.widgets?.layout ?? []).filter((id) => !isHeading(id));
  const taken = Saved.safeParse(getStored(page, ARRANGED)).data?.off ?? [];
  return { on: widgets.filter((id) => !taken.includes(id)), off: widgets.filter((id) => taken.includes(id)) };
}

export const offWidgets = (page: string): string[] => sides(page).off;

export function isResting(collector: string): boolean {
  const [page = "", source = ""] = collector.split(".");
  if (pageNamed(page)?.manifest.on.length) return false;
  const { on, off } = sides(page);
  if (!off.length) return false;
  const name = new RegExp(`\\b${source}\\b`);
  const names = (id: string) => {
    const file = join(pageDir(page), "widgets", `${id}.js`);
    return existsSync(file) && name.test(readFileSync(file, "utf8"));
  };
  return off.some(names) && !on.some(names);
}
