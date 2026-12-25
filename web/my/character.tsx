import { renderToStaticMarkup } from "react-dom/server";
import type { Character, Mood, Who } from "../../lib/looks.ts";
import { faceClass, FaceInside, faceVars } from "../live/FaceInside.tsx";
import type { Lang } from "../../lib/lang.ts";

export const OWN = "tw-";
const owned = (classes: string) => classes.split(" ").map((c) => OWN + c).join(" ");
const PRELOAD = /<link[^>]*>/g;
const PEOPLE = ["twin", "worker"] as const satisfies Who[];
const MOODS = ["look", "work", "ask", "stuck", "listen", "quiet", "done"] as const satisfies Mood[];

function faceOf(look: Character, who: Who, mood: Mood) {
  const body = look.body(who, mood);
  return {
    kind: owned(faceClass(who, mood, body)),
    vars: Object.entries(faceVars(body)).map(([key, value]) => `${key}:${value};`).join(""),
    inside: renderToStaticMarkup(<FaceInside body={{ ...body, src: `_twin${body.src}` }} mood={mood} />).replace(PRELOAD, "").replace(/class="([^"]+)"/g, (_, classes: string) => `class="${owned(classes)}"`),
  };
}

export const characterScript = (look: Character, lang: Lang): string =>
  `export const lang = ${JSON.stringify(lang)};\nexport const faces = ${JSON.stringify(Object.fromEntries(PEOPLE.map((who) => [who, Object.fromEntries(MOODS.map((mood) => [mood, faceOf(look, who, mood)]))])))};\n`;
