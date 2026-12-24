import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { isBuiltIn, LOOK_ID, type OwnLook, type Who } from "./looks.ts";
import { PROFILE_DIR } from "./profile.ts";

export const LOOKS_DIR = join(PROFILE_DIR, "looks");
export const FACE_SIZE = 384;
const NAME_MAX = 24;

const Color = z.string().regex(/^#[0-9a-f]{6}$/i, { error: () => tr("ต้องเป็นสีแบบ #rrggbb", "must be a colour like #rrggbb") });
const At = z.number().min(0).max(64);
const Point = z.tuple([At, At]);
const Percent = z.number().min(0).max(20).optional();
const Part = z.object({
  eyes: z.enum(["dark", "light", "glow", "big"]).default("dark"),
  at: z.tuple([Point, Point]),
  w: z.number().positive().max(32),
  h: z.number().positive().max(32),
  gaze: z.object({ x: Percent, y: Percent, dx: Percent, dy: Percent, lift: Percent }).optional(),
  colors: z.object({ lit: Color.optional(), halo: Color.optional() }).optional(),
});
const Name = z.string().trim().min(1).max(NAME_MAX);
export const LookFile = z.object({ name: Name, helper: Name, shine: Color, skin: z.enum(["fur", "jelly", "candy", "blocks"]), twin: Part, worker: Part, agent: Part.optional() });
export type LookFile = z.infer<typeof LookFile>;

export type BadLook = { id: string; file: string; why: string };
export const lookPicture = (id: string, who: Who) => join(LOOKS_DIR, id, `${who}.webp`);

export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (b.length < 30 || b.toString("latin1", 0, 4) !== "RIFF" || b.toString("latin1", 8, 12) !== "WEBP") return null;
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 };
  if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (kind !== "VP8L") return null;
  const bits = b.readUInt32LE(21);
  return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
}

function pictureProblem(id: string, who: Who): string | null {
  const file = lookPicture(id, who);
  if (!existsSync(file)) return tr(`ไม่มี ${shown(file)}`, `${shown(file)} is missing`);
  const size = pictureSize(readFileSync(file));
  if (!size) return tr(`${shown(file)} ไม่ใช่ภาพ WebP`, `${shown(file)} is not a WebP picture`);
  return size.width === FACE_SIZE && size.height === FACE_SIZE ? null : tr(`${shown(file)} ต้องเป็น ${FACE_SIZE} × ${FACE_SIZE} (ได้ ${size.width} × ${size.height})`, `${shown(file)} must be ${FACE_SIZE} × ${FACE_SIZE} (it is ${size.width} × ${size.height})`);
}

export function readLook(id: string): { ok: true; look: OwnLook } | { ok: false; bad: BadLook } {
  const file = join(LOOKS_DIR, id, "look.json");
  const bad = (why: string) => ({ ok: false as const, bad: { id, file: shown(file), why } });
  if (!LOOK_ID.test(id)) return bad(tr(`ชื่อโฟลเดอร์ ${id} ต้องเป็น a-z 0-9 -`, `the folder name ${id} may use only a-z 0-9 -`));
  if (isBuiltIn(id)) return bad(tr(`ชื่อ ${id} เป็นตัวละครของ engine: เปลี่ยนชื่อโฟลเดอร์`, `${id} is a character of the engine: rename the folder`));
  if (!existsSync(file)) return bad(tr(`ไม่มี ${shown(file)}`, `${shown(file)} is missing`));
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return bad(`${shown(file)}: ${e instanceof Error ? e.message : String(e)}`);
  }
  const parsed = LookFile.safeParse(raw);
  if (!parsed.success) return bad(`${shown(file)}: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}`);
  const parts: Who[] = parsed.data.agent ? ["twin", "worker", "agent"] : ["twin", "worker"];
  const wrong = parts.map((who) => pictureProblem(id, who)).find((p) => p !== null);
  if (wrong) return bad(wrong);
  const stamp = Math.max(...parts.map((who) => statSync(lookPicture(id, who)).mtimeMs)).toString(36);
  return { ok: true, look: { ...parsed.data, id, stamp } };
}

export const lookFolders = () => (existsSync(LOOKS_DIR) ? readdirSync(LOOKS_DIR, { withFileTypes: true }).flatMap((d) => (d.isDirectory() && !d.name.startsWith(".") ? [d.name] : [])).sort() : []);

export function ownLooks(): { looks: OwnLook[]; bad: BadLook[] } {
  const read = lookFolders().map(readLook);
  return { looks: read.flatMap((r) => (r.ok ? [r.look] : [])), bad: read.flatMap((r) => (r.ok ? [] : [r.bad])) };
}
