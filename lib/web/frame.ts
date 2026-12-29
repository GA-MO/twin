import { OWN } from "../../web/my/character.tsx";
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { LOOKS_DIR } from "../look-file.ts";
import { LOOK_ID } from "../looks.ts";
import { isWidgetPage, pageDir, pageNamed } from "../mods.ts";
import { inside } from "../paths.ts";
import { CODE_ROOT } from "../profile.ts";
import { widgetStyle } from "./widget-style.ts";

const WEB = join(CODE_ROOT, "web");
const WIDGETS = join(WEB, "widgets");
export const WIDGET_FILES = new Set(["shell.js", "kit.js", "page.js", "pet.js", "arrange.js", "dock.js", "label.js", "order.js", "select.js", "base.css"]);
export const PROMISED_FILES = ["shell.js", "kit.js", "base.css", "twin.js", "twin.css", "face.css"] as const;
export const MADE_FILES = { "twin.js": "text/javascript", "twin.css": "text/css", "character.js": "text/javascript", "face.css": "text/css" } as const;
type MadeFile = keyof typeof MADE_FILES;
const isMade = (name: string): name is MadeFile => Object.hasOwn(MADE_FILES, name);
const HIDDEN = new Set([".ts", ".tsx", ".mts", ".cts"]);
const WIDGET_STYLE = /^(page|widgets\/[^/]+)\.css$/;
const FACE = /^[a-z0-9-]+\.webp$/;
const FONT = /^[A-Za-z0-9-]+\.woff2$/;
export const FRAME_TOKENS = ["ink", "panel", "raised", "selected", "fore", "body", "mut", "live", "late", "wait", "asleep", "rain", "line", "fill", "fill-hover"] as const;

const frameCsp = (here: string) =>
  [
    "sandbox allow-scripts",
    "default-src 'none'",
    `script-src 'unsafe-inline' ${here}`,
    `style-src 'unsafe-inline' ${here}`,
    `img-src data: blob: ${here}`,
    `media-src data: blob: ${here}`,
    `font-src data: ${here}`,
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'",
  ].join("; ");

const FILE_CSP = "sandbox; default-src 'none'; style-src 'unsafe-inline'";

const FONTS = [
  ["Geist", "100 900", "Geist-Variable", ""],
  ...["400", "500", "600"].map((w) => ["PlexThai", w, `PlexThai-${w}`, "unicode-range:U+0E00-0E7F;"]),
];

const tokenValues = (tokens: string) => new Map([...tokens.matchAll(/--([a-z0-9-]+):([^;}]+)[;}]/g)].map((m) => [m[1]!, m[2]!.trim()] as const));

export function frameStyle(tokens: string, isLight: boolean): string {
  const values = tokenValues(tokens);
  const own = FRAME_TOKENS.map((t) => `--twin-${t}:${values.get(t) ?? "initial"}`);
  const fonts = FONTS.map(([family, weight, file, range]) => `@font-face{font-family:"Twin ${family}";font-weight:${weight};font-display:swap;${range}src:url(fonts/${file}.woff2)}`);
  return `${fonts.join("\n")}
:root{${own.join(";")};--twin-font:"Twin Geist","Twin PlexThai",system-ui,sans-serif}
:where(:root){color-scheme:${isLight ? "light" : "dark"};${isLight ? "background:var(--twin-ink);" : ""}color:var(--twin-fore);font:400 14px/1.5 var(--twin-font);-webkit-font-smoothing:antialiased}
:where(body){margin:0}
:where(button,input,textarea,select){font:inherit;color:inherit}`;
}

const FACE_TOKENS = ["ink", "body", "late", "asleep-eye"] as const;

export function faceStyle(face: string, tokens: string): string {
  const values = tokenValues(tokens);
  const own = face.replaceAll("face-", `${OWN}face-`).replace(/\.(?=[a-z])/g, `.${OWN}`).replaceAll(" Geist,", ' "Twin Geist",');
  return `${own}\n.${OWN}face{${FACE_TOKENS.map((t) => `--${t}:${values.get(t) ?? "initial"}`).join(";")}}\n@media (prefers-reduced-motion:reduce){.${OWN}face,.${OWN}face *{animation:none!important;transition:none!important}}`;
}

const ownRewriter = new HTMLRewriter().on(`link[rel~="preconnect" i],link[rel~="dns-prefetch" i]`, { element: (link) => void link.remove() }).on("template[shadowrootmode]", { element: (template) => void template.removeAttribute("shadowrootmode") }).on("script[src]:not([crossorigin])", { element: (script) => void script.setAttribute("crossorigin", "anonymous") });

function headed(html: string, at: string): string {
  const head = `<link rel="stylesheet" href="${at}_twin/twin.css"><script src="${at}_twin/twin.js"></script>`;
  const start = /^\s*(?:<!--[\s\S]*?-->\s*)*<!doctype[^>]*>/i.exec(html)?.[0];
  return start === undefined ? `<!doctype html>${head}${html}` : `${start}${head}${html.slice(start.length)}`;
}

function engineFile([kind = "", ...rest]: string[]): string | null {
  const [a = "", b = "", c = ""] = rest;
  if (!rest.length && WIDGET_FILES.has(kind)) return join(WIDGETS, kind);
  if (kind === "fonts" && rest.length === 1 && FONT.test(a)) return join(WEB, "fonts", a);
  if (kind === "faces" && rest.length === 1 && FACE.test(a)) return join(WEB, "live/faces", a);
  if (kind === "faces" && rest.length === 3 && a === "own" && LOOK_ID.test(b) && FACE.test(c)) return join(LOOKS_DIR, b, c);
  return null;
}

function ownFile(page: string, parts: string[]): string | null {
  if (parts.some((p) => !p || p.startsWith(".") || /[/\\:]/.test(p))) return null;
  const asked = join(pageDir(page), ...parts);
  if (!existsSync(asked)) return null;
  const dir = realpathSync.native(pageDir(page));
  const file = realpathSync.native(asked);
  const [first = ""] = relative(dir, file).split(sep);
  return inside(dir, file) && first.toLowerCase() !== "store" && !HIDDEN.has(extname(file).toLowerCase()) && statSync(file).isFile() ? file : null;
}

export type Frames = { at: string; hostPolicy(host: string): string; serve(host: string, parts: string[], query: URLSearchParams): Response };

export function createFrames(made: Record<MadeFile, () => string>): Frames {
  const key = crypto.randomUUID().replaceAll("-", "");
  const at = `/mod/${key}/`;
  return {
    at,
    hostPolicy: (host) => `frame-src http://${host}/mod/`,
    serve(host, [given, page = "", ...rest], query) {
      const missing = new Response("Not found", { status: 404 });
      if (given !== key || !pageNamed(page)) return missing;
      const base = `${at}${encodeURIComponent(page)}/`;
      const headers = {
        "content-security-policy": frameCsp(`http://${host}${base}`),
        "access-control-allow-origin": "null",
        "cross-origin-resource-policy": "cross-origin",
        "x-content-type-options": "nosniff",
        "x-dns-prefetch-control": "off",
        "referrer-policy": "no-referrer",
        "cache-control": "no-store",
      };
      const text = (body: string, type: string) => new Response(body, { headers: { ...headers, "content-type": `${type}; charset=utf-8` } });
      const path = rest.length === 1 && rest[0] === "" ? ["index.html"] : rest;
      if (path[0] === "_twin") {
        const [, name = ""] = path;
        if (path.length === 2 && isMade(name)) return text(made[name](), MADE_FILES[name]);
        const file = engineFile(path.slice(1));
        return file && existsSync(file) ? new Response(Bun.file(file), { headers: { ...headers, "content-security-policy": FILE_CSP } }) : missing;
      }
      const own = ownFile(page, path);
      const isEngines = !own && isWidgetPage(page);
      if (isEngines && WIDGET_STYLE.test(path.join("/"))) return text("", "text/css");
      const file = isEngines && path.join("/") === "index.html" ? join(WIDGETS, "index.html") : own;
      if (!file) return missing;
      if (query.has("scoped") && extname(file) === ".css") return text(widgetStyle(readFileSync(file, "utf8")), "text/css");
      return /\.html?$/i.test(file) ? text(headed(ownRewriter.transform(readFileSync(file, "utf8")), base), "text/html") : new Response(Bun.file(file), { headers: { ...headers, "content-security-policy": FILE_CSP } });
    },
  };
}
