import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { drawn, Pictures, read } from "../../lib/draw.ts";
import { PLACES } from "../../lib/places.ts";
import { CELL, COLUMNS, SIDE, SPAN } from "../../lib/turn.ts";

const ROOT = join(import.meta.dir, "../..");
const OUT = join(ROOT, "web/live/turns");
const TABLE = join(ROOT, "lib/turns.ts");
const FIRST = join(import.meta.dir, "first");
const AT_ONCE = 3;

const Point = z.tuple([z.number(), z.number()]);
const Spot = z.tuple([z.number(), z.number(), z.number()]);
const Turns = z.record(z.string(), z.object({ eye: Spot, bend: z.number(), camera: Spot.nullable(), scale: z.number(), floor: z.number(), rise: z.number(), fall: z.tuple([Point, Point]), roll: z.number() }));
const Turned = z.object({ sheets: Pictures, turns: Turns });
type Turned = z.infer<typeof Turned>;

async function first(): Promise<Turned> {
  const built = await Bun.build({ entrypoints: [join(FIRST, "page.ts")], target: "browser", minify: true, throw: false });
  const [code] = built.outputs;
  if (!code) throw new Error("scripts/faces/first did not build: run bun install in that folder once");
  return Turned.parse(await read(`<!doctype html><body><script type="module">${(await code.text()).replaceAll("</script", "<\\/script")}</script>`));
}

const FIRST_LOOKS = ["glass", "candy"];
const only = process.argv.slice(2);
const before = existsSync(TABLE) ? Turns.parse((await import(TABLE)).TURNS) : {};
const unknown = only.filter((name) => !(name in PLACES) && !(name in before) && !FIRST_LOOKS.includes(name));
if (unknown.length) throw new Error(`there is no body called ${unknown.join(", ")}`);
const names = Object.keys(PLACES).filter((name) => !only.length || only.includes(name));
const found: Turned[] = !only.length || only.some((name) => FIRST_LOOKS.some((look) => name.startsWith(look))) ? [await first()] : [];
for (let i = 0; i < names.length; i += AT_ONCE) {
  found.push(Turned.parse(await drawn({ turns: { names: names.slice(i, i + AT_ONCE), cell: CELL, span: SPAN, columns: COLUMNS, side: SIDE } })));
  console.log(`${Math.min(i + AT_ONCE, names.length)} of ${names.length} drawn`);
}

mkdirSync(OUT, { recursive: true });
for (const { sheets } of found) for (const [name, bytes] of Object.entries(sheets)) writeFileSync(join(OUT, `${name}.webp`), bytes);
const drawnNow = Object.fromEntries(found.flatMap(({ turns }) => Object.entries(turns)));
const lines = Object.entries({ ...before, ...drawnNow }).map(([name, turn]) => `  ${JSON.stringify(name)}: ${JSON.stringify(turn)},`);
writeFileSync(TABLE, `import type { Turn } from "./turn.ts";\n\nexport const TURNS = {\n${lines.join("\n")}\n} as const satisfies Record<string, Turn>;\n`);
console.log(`${Object.keys(drawnNow).length} drawn, ${lines.length} turn`);
