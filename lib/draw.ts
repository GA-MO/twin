import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { chrome } from "./chrome.ts";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { FACE_SIZE, LOOKS_DIR, lookPicture, readLook } from "./look-file.ts";
import { isBuiltIn, LOOK_ID } from "./looks.ts";
import { CODE_ROOT } from "./profile.ts";

const PAGE = join(CODE_ROOT, "scripts/faces/faces.html");
const WEBP = "data:image/webp;base64,";
const Point = z.tuple([z.number(), z.number()]);
const Place = z.object({ at: z.tuple([Point, Point]), w: z.number(), h: z.number() });
type Place = z.infer<typeof Place>;

const Color = z.string().regex(/^#[0-9a-f]{6}$/i);
const Drawn = z.object({
  layers: z.array(z.object({ shape: z.number().int().min(0), material: z.enum(["fur", "jelly", "candy", "blocks"]), top: Color, bottom: Color })).min(1),
  ring: z.boolean().optional(),
  eyes: z.object({ y: z.number(), gap: z.number(), z: z.number(), w: z.number().optional(), h: z.number().optional() }),
});
const DrawFile = z.object({ twin: Drawn, worker: Drawn, agent: Drawn.optional() });
type Bodies = Record<string, z.infer<typeof Drawn>>;

const WATCH = '<script>addEventListener("error",e=>{const p=document.createElement("pre");p.id="wrong";p.textContent=e.message;document.body.append(p)})</script>';

export async function read(html: string): Promise<unknown> {
  const dir = mkdtempSync(join(tmpdir(), "twin-faces-"));
  try {
    const file = join(dir, "faces.html");
    writeFileSync(file, html.replace("<body>", () => `<body>${WATCH}`));
    const page = await chrome(["--enable-gpu", "--enable-unsafe-swiftshader", "--virtual-time-budget=300000", "--dump-dom", pathToFileURL(file).href]);
    const found = /<pre id="faces">(.*?)<\/pre>/s.exec(page)?.[1];
    if (!found) throw new Error(tr(`วาดไม่ได้: ${/<pre id="wrong">(.*?)<\/pre>/s.exec(page)?.[1] ?? "Chrome ไม่บอกสาเหตุ"}`, `nothing was drawn: ${/<pre id="wrong">(.*?)<\/pre>/s.exec(page)?.[1] ?? "Chrome did not say why"}`));
    return JSON.parse(found);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export const drawn = (given: object): Promise<unknown> => read(readFileSync(PAGE, "utf8").replace("<body>", () => `<body><script>window.DRAW=${JSON.stringify(given).replaceAll("<", "\\u003c")}</script>`));

export const Pictures = z.record(z.string(), z.string().startsWith(WEBP).transform((url) => Buffer.from(url.slice(WEBP.length), "base64")));
const Faces = z.object({ pictures: Pictures, places: z.record(z.string(), Place) });

export async function drawFaces(bodies: Bodies | null, shape: string | null): Promise<{ pictures: Map<string, Buffer>; places: Record<string, Place> }> {
  const { pictures, places } = Faces.parse(await drawn({ bodies, shape }));
  return { pictures: new Map(Object.entries(pictures)), places };
}

const Started = z.looseObject({ twin: z.looseObject({}).optional(), worker: z.looseObject({}).optional(), agent: z.looseObject({}).optional() });
const START = { helper: "Helper", shine: "#8a6cff", skin: "candy" };

export async function drawLook(id: string): Promise<string[]> {
  const dir = join(LOOKS_DIR, id);
  if (!LOOK_ID.test(id) || isBuiltIn(id)) throw new Error(tr(`ใช้ชื่อ ${id} ไม่ได้: ต้องเป็น a-z 0-9 - และไม่ซ้ำกับของ engine`, `${id} cannot be used: a-z 0-9 - only, and not a name the engine has`));
  const source = join(dir, "draw.json");
  if (!existsSync(source)) throw new Error(tr(`ไม่มี ${shown(source)}`, `${shown(source)} is missing`));
  const parsed = DrawFile.safeParse(JSON.parse(readFileSync(source, "utf8")));
  if (!parsed.success) throw new Error(`${shown(source)}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  const shapeFile = join(dir, "shape.glsl");
  const { twin, worker, agent } = parsed.data;
  const { pictures, places } = await drawFaces({ twin, worker, ...(agent ? { agent } : {}) }, existsSync(shapeFile) ? readFileSync(shapeFile, "utf8") : null);
  const lookFile = join(dir, "look.json");
  const look = existsSync(lookFile) ? Started.parse(JSON.parse(readFileSync(lookFile, "utf8"))) : { name: id.charAt(0).toUpperCase() + id.slice(1), ...START };
  const placed = Object.fromEntries(Object.entries(places).map(([who, place]) => [who, { ...Started.parse(look)[who as "twin" | "worker" | "agent"], ...place }]));
  for (const who of ["twin", "worker", "agent"] as const) {
    const picture = pictures.get(who);
    if (picture) writeFileSync(lookPicture(id, who), picture);
  }
  writeFileSync(lookFile, `${JSON.stringify({ ...look, ...placed }, null, 2)}\n`);
  const read = readLook(id);
  if (!read.ok) throw new Error(read.bad.why);
  return [tr(`วาดแล้ว ${pictures.size} ภาพ (${FACE_SIZE} × ${FACE_SIZE}) ใน ${shown(dir)}/`, `Drew ${pictures.size} pictures (${FACE_SIZE} × ${FACE_SIZE}) in ${shown(dir)}/`), tr(`ดูว่าตาอยู่ตรงไหน: bun twin.ts look check ${id} · ใช้เลย: bun twin.ts profile look=${id}`, `See where the eyes land: bun twin.ts look check ${id} · use it: bun twin.ts profile look=${id}`)];
}
