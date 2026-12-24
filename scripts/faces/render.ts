import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { drawFaces } from "../../lib/draw.ts";

const ROOT = join(import.meta.dir, "../..");
const { pictures, places } = await drawFaces(null, null);
for (const [name, bytes] of pictures) writeFileSync(join(ROOT, "web/live/faces", `${name}.webp`), bytes);
const lines = Object.entries(places).map(([name, p]) => `  ${JSON.stringify(name)}: { at: ${JSON.stringify(p.at)}, w: ${p.w}, h: ${p.h} },`);
writeFileSync(join(ROOT, "lib/places.ts"), `export const PLACES = {\n${lines.join("\n")}\n} as const;\n`);
console.log(`${lines.length} faces drawn`);
