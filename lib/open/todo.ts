import { z } from "zod";
import { rank } from "../brief.ts";
import { enabledCollectors, readFragments } from "../collector.ts";
import { loadProfile } from "../profile.ts";
import { defineOpen, SECONDS } from "./define.ts";

export const Todo = z.object({ id: z.string(), title: z.string(), project: z.string().nullable(), due: z.string().nullable(), from: z.string() });

export default defineOpen({
  schema: z.array(Todo),
  everyMs: 5 * SECONDS,
  async read({ now }) {
    const fragments = readFragments(await enabledCollectors(loadProfile()));
    const from = new Map(fragments.flatMap((f) => f.items.map((i) => [i, f.name] as const)));
    return rank([...from.keys()], now).map((i) => ({ id: i.key, title: i.title, project: i.project ?? null, due: i.due?.slice(0, 10) ?? null, from: from.get(i) ?? "" }));
  },
});
