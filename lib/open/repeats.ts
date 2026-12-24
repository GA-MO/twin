import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

export const Repeats = z.array(z.object({ title: z.string(), as: z.enum(["skill", "command"]), times: z.number(), days: z.number(), project: z.string().nullable() }));

export default defineOpen({ schema: Repeats, everyMs: MINUTES, read: () => dataOf("patterns", Repeats) ?? [] });
