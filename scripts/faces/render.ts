import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";
import { z } from "zod";

const CHROME = process.env["CHROME"] ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const LIVE = join(import.meta.dir, "../../web/live");
const WEBP = "data:image/webp;base64,";
const Point = z.tuple([z.number(), z.number()]);
const Faces = z.object({
  pictures: z.record(z.string(), z.string().startsWith(WEBP)),
  places: z.record(z.string(), z.object({ at: z.tuple([Point, Point]), w: z.number(), h: z.number() })),
});

const home = mkdtempSync(join(tmpdir(), "twin-faces-"));
try {
  const page = await $`${CHROME} --headless=new --user-data-dir=${home} --no-first-run --enable-gpu --virtual-time-budget=300000 --dump-dom ${`file://${join(import.meta.dir, "faces.html")}`}`.quiet().text();
  const found = /<pre id="faces">(.*?)<\/pre>/s.exec(page)?.[1];
  if (!found) throw new Error("the page drew no faces: open scripts/faces/faces.html in Chrome and read its console");
  const { pictures, places } = Faces.parse(JSON.parse(found));
  for (const [name, url] of Object.entries(pictures)) writeFileSync(join(LIVE, "faces", `${name}.webp`), Buffer.from(url.slice(WEBP.length), "base64"));
  const lines = Object.entries(places).map(([name, p]) => `  ${JSON.stringify(name)}: { at: ${JSON.stringify(p.at)}, w: ${p.w}, h: ${p.h} },`);
  writeFileSync(join(LIVE, "places.ts"), `export const PLACES = {\n${lines.join("\n")}\n} as const;\n`);
  console.log(`${lines.length} faces drawn`);
} finally {
  rmSync(home, { recursive: true, force: true });
}
