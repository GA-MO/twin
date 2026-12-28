import { existsSync, mkdirSync } from "node:fs";
import { basename, join } from "node:path";
import { chrome } from "./chrome.ts";
import { shown } from "./extensions.ts";
import { tr } from "./lang.ts";
import { LOOKS_DIR, readLook } from "./look-file.ts";
import { CODE_ROOT, ROOT } from "./profile.ts";

const CLIENT = join(CODE_ROOT, "web");
const OUT = join(ROOT, "state/looks");
const HTML = '<!doctype html><html lang="en"><meta charset="utf-8"><link rel="stylesheet" href="/check.css"><div id="app"></div><script type="module" src="/check.js"></script></html>';

export async function checkLook(id: string): Promise<string[]> {
  const read = readLook(id);
  if (!read.ok) throw new Error(read.bad.why);
  const built = await Bun.build({ entrypoints: [join(CLIENT, "live/check.tsx")], target: "browser", external: ["/fonts/*"], naming: "[name].[ext]", define: { "process.env.NODE_ENV": '"production"' } });
  if (!built.success) throw new Error(built.logs.map(String).join("\n"));
  const assets = new Map(built.outputs.map((o) => [`/${basename(o.path)}`, o]));
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const { pathname } = new URL(req.url);
      const asset = assets.get(pathname);
      if (asset) return new Response(asset);
      if (pathname === "/look.json") return Response.json(read.look);
      const own = pathname.startsWith("/faces/own/");
      const file = own ? join(LOOKS_DIR, id, basename(pathname)) : pathname.startsWith("/faces/") ? join(CLIENT, "live", pathname) : pathname.startsWith("/fonts/") ? join(CLIENT, pathname) : null;
      if (file) return existsSync(file) ? new Response(Bun.file(file)) : new Response(null, { status: 404 });
      return new Response(HTML, { headers: { "content-type": "text/html" } });
    },
  });
  try {
    mkdirSync(OUT, { recursive: true });
    const picture = join(OUT, `${id}.png`);
    await chrome(["--force-device-scale-factor=2", "--force-prefers-no-reduced-motion", "--window-size=900,1240", "--virtual-time-budget=4000", `--screenshot=${picture}`, `http://127.0.0.1:${server.port}/`]);
    if (!existsSync(picture)) throw new Error(tr("Chrome ไม่ได้ถ่ายภาพ", "Chrome took no picture"));
    return [tr(`ใช้ได้ · ภาพทุกอารมณ์: ${shown(picture)}`, `It works · a picture of every mood: ${shown(picture)}`)];
  } finally {
    await server.stop(true);
  }
}
