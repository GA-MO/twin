import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { VERSION } from "../lib/version.ts";
import { surfaceNow } from "../test/surface.ts";

const version = process.argv[2] ?? VERSION;
const file = join(import.meta.dir, "../test/mods", version, "surface.json");
writeFileSync(file, `${JSON.stringify(surfaceNow(), null, 1)}\n`);
console.log(file);
