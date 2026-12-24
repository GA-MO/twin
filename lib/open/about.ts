import { z } from "zod";
import { readIdentity } from "../identity.ts";
import { loadProfile, ROOT } from "../profile.ts";
import { readSkills } from "../skills.ts";
import { enabledCollectors, loadCollector } from "../collector.ts";
import { DEFAULT_LOOK, faceOf } from "../looks.ts";
import { ownLooks } from "../look-file.ts";
import { defineOpen, SECONDS } from "./define.ts";

const Point = z.tuple([z.number(), z.number()]);
const flat = ([x, y]: readonly [number, number]): z.infer<typeof Point> => [x, y];
const Face = z.object({ picture: z.string(), eyes: z.enum(["dark", "light", "glow", "big"]), at: z.tuple([Point, Point]), w: z.number(), h: z.number() });

export default defineOpen({
  schema: z.object({
    name: z.string(),
    look: z.object({ id: z.string(), name: z.string(), helper: z.string().nullable(), twin: Face, worker: Face }),
    skills: z.array(z.object({ name: z.string(), isOwn: z.boolean() })),
    connections: z.array(z.object({ name: z.string(), title: z.string() })),
    may: z.array(z.object({ what: z.string(), how: z.enum(["observe", "ask", "draft", "tell", "silent"]) })),
    knows: z.array(z.object({ subject: z.string(), sure: z.number() })),
  }),
  everyMs: 10 * SECONDS,
  async read() {
    const profile = loadProfile();
    const own = ownLooks().looks;
    const look = faceOf(profile.look, own) ?? faceOf(DEFAULT_LOOK, own);
    if (!look) throw new Error(`no character ${profile.look}`);
    const faceFor = (who: "twin" | "worker") => {
      const { src, eyes, at, w, h } = look.body(who, "work");
      return { picture: `_twin${src}`, eyes, at: [flat(at[0]), flat(at[1])] satisfies z.infer<typeof Face>["at"], w, h };
    };
    const identity = readIdentity();
    const names = await enabledCollectors(profile);
    return {
      name: profile.name,
      look: { id: look.id, name: look.name, helper: look.helper, twin: faceFor("twin"), worker: faceFor("worker") },
      skills: readSkills(ROOT, profile.name).skills.filter((s) => s.source !== "mode").map((s) => ({ name: s.name, isOwn: s.source === "profile" })),
      connections: await Promise.all(names.map(async (name) => ({ name, title: (await loadCollector(name)).title }))),
      may: identity.autonomy.map((a) => ({ what: a.name, how: a.level })),
      knows: identity.coverage.map((c) => ({ subject: c.topic, sure: c.confidence })),
    };
  },
});
