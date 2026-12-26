import { z } from "zod";
import { dataOf } from "./collected.ts";
import { defineOpen, MINUTES } from "./define.ts";

export const Packages = z.array(
  z.object({
    project: z.string(),
    advisories: z.array(z.object({ package: z.string(), severity: z.string() })),
    behind: z.array(z.object({ package: z.string(), current: z.string(), latest: z.string() })),
  }),
);

export default defineOpen({ schema: Packages, everyMs: MINUTES, read: () => dataOf("deps", Packages) ?? [] });
