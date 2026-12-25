import { z } from "zod";
import { collectorNames } from "../collector.ts";
import { isPageSource } from "../mods.ts";
import { collected } from "./collected.ts";
import { defineOpen, SECONDS } from "./define.ts";

const PRIVATE: readonly string[] = ["history", "identity", "onboard", "reflect", "audit", "journal", "patterns"];

export const Collected = z
  .object({
    name: z.string(),
    title: z.string(),
    status: z.enum(["ok", "off", "error"]),
    why: z.string().nullable(),
    ranAt: z.number(),
    okAt: z.number().nullable(),
    text: z.string(),
    items: z.array(z.object({ id: z.string(), title: z.string(), project: z.string().nullable(), due: z.string().nullable() })),
    data: z.unknown(),
  })
  .nullable();
export type Collected = z.infer<typeof Collected>;

export const isOpenCollector = (name: string) => !PRIVATE.includes(name) && (collectorNames().includes(name) || isPageSource(name));

export function collectedOf(name: string): Collected {
  const f = isOpenCollector(name) ? collected(name) : null;
  if (!f) return null;
  return {
    name: f.name,
    title: f.title,
    status: f.status,
    why: f.why ?? null,
    ranAt: Date.parse(f.ranAt),
    okAt: f.okAt ? Date.parse(f.okAt) : null,
    text: f.body,
    items: f.items.map((i) => ({ id: i.key, title: i.title, project: i.project ?? null, due: i.due ?? null })),
    data: f.data ?? null,
  };
}

export const collectorSource = (name: string) => defineOpen({ schema: Collected, everyMs: 5 * SECONDS, read: () => collectedOf(name) });
