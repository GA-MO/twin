import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { PAGES_DIR } from "./mods.ts";

export const TabsFile = z.object({ order: z.array(z.string()).default([]) });
const FILE = join(PAGES_DIR, "tabs.json");

export function readTabs(): { order: string[]; bad: string | null } {
  if (!existsSync(FILE)) return { order: [], bad: null };
  try {
    return { ...TabsFile.parse(JSON.parse(readFileSync(FILE, "utf8"))), bad: null };
  } catch {
    return { order: [], bad: 'must be { "order": ["page name", …] }' };
  }
}
