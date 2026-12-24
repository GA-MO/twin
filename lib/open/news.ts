import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

export const News = z.array(z.object({ title: z.string(), summary: z.string(), idea: z.string().nullable(), group: z.string(), from: z.string(), project: z.string().nullable(), score: z.number(), link: z.string() }));

export default defineOpen({ schema: News, everyMs: MINUTES, read: () => dataOf("radar", News) ?? [] });
