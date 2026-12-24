import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

const Size = z.object({ name: z.string(), bytes: z.number() });
export const Disk = z.object({ free: z.number(), used: z.number(), total: z.number(), largest: z.array(Size) }).nullable();

export default defineOpen({ schema: Disk, everyMs: MINUTES, read: () => dataOf("disk", Disk) ?? null });
