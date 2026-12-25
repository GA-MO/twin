import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { tr } from "./lang.ts";
import { CODE_ROOT, PROFILE_DIR } from "./profile.ts";

export const THEME_FILE = join(PROFILE_DIR, "theme.json");
const TOKENS = join(CODE_ROOT, "web/tokens.css");
const GREYS = ["ink", "panel", "raised", "selected", "asleep", "mut", "body", "fore"] as const;
const ACCENTS = ["live", "late", "wait"] as const;
const COLOURS = [...GREYS, ...ACCENTS] as const;
type Name = (typeof COLOURS)[number];

const AA = 4.5;
const APART = 6;
const GREY_CHROMA = 0.04;
const LIGHT_SHADOW = 0.3;
const SAME_HUE = 30;
const SAME_LIGHT = 0.12;
const LAYERS = ["ink", "panel", "raised", "selected"] as const;
const READ_ON: Partial<Record<Name, readonly Name[]>> = { fore: LAYERS, body: LAYERS, mut: LAYERS, live: ["ink", "panel"], late: ["ink", "panel"], ink: ["live", "late"] };
const SETTLED = ["body", "mut", "live", "late"] as const;
const SETTLE_STEPS = 20;
const LITERAL = /#[0-9a-f]{3,8}\b|rgba?\([^()]*\)/gi;
const RULE = /([^{}]*)\{([^{}]*)\}/g;
const KEPT = /^\s*(--rain|(-webkit-)?mask(-image)?):/;
const DRAWN_ON_FACES = ".face";

const Colour = z.string().regex(/^#[0-9a-f]{6}$/i, { error: () => tr("ต้องเป็นสีแบบ #rrggbb", "must be a colour like #rrggbb") });
export const ThemeFile = z.object({ ink: Colour, panel: Colour, raised: Colour, selected: Colour, asleep: Colour, mut: Colour, body: Colour, fore: Colour, live: Colour, late: Colour, wait: Colour, rain: z.array(Colour).min(2).max(12) }).partial();
type ThemeFile = z.infer<typeof ThemeFile>;

type Lab = { l: number; a: number; b: number };
export type Theme = { sign: string; ink: string; isLight: boolean; recolour(css: string): string };

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const curved = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
type Rgb = [number, number, number];

function labOf([r, g, b]: Rgb): Lab {
  const [x, y, w] = [linear(r / 255), linear(g / 255), linear(b / 255)];
  const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * w);
  const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * w);
  const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * w);
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a: 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, b: 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s };
}

function rgbOf({ l, a, b }: Lab): Rgb {
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const w = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const byte = (v: number) => Math.round(255 * curved(Math.min(1, Math.max(0, v))));
  return [byte(4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * w), byte(-1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * w), byte(-0.0041960863 * x - 0.7034186147 * y + 1.707614701 * w)];
}

const channels = (text: string): [number, number, number, number] | null => Bun.color(text, "[rgba]");
const hex = (rgb: Rgb) => `#${rgb.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
const chroma = ({ a, b }: Lab) => Math.hypot(a, b);
const hue = ({ a, b }: Lab) => (Math.atan2(b, a) * 180) / Math.PI;
const between = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
const parsed = (text: string): Rgb => {
  const [r, g, b] = channels(text) ?? [0, 0, 0];
  return [r, g, b];
};

const luminance = (rgb: Rgb) => 0.2126 * linear(rgb[0] / 255) + 0.7152 * linear(rgb[1] / 255) + 0.0722 * linear(rgb[2] / 255);
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(parsed(a)), luminance(parsed(b))];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const defaults = (): Record<Name, string> => {
  const css = readFileSync(TOKENS, "utf8");
  const find = (name: string) => new RegExp(`--${name}:(#[0-9a-f]{6})\\b`).exec(css)?.[1] ?? "#000000";
  return { ink: find("ink"), panel: find("panel"), raised: find("raised"), selected: find("selected"), asleep: find("asleep"), mut: find("mut"), body: find("body"), fore: find("fore"), live: find("live"), late: find("late"), wait: find("wait") };
};

type Colours = { [K in Name]?: string | undefined };

function mapper(given: Colours, was: Record<Name, string>, settled: Colours = {}) {
  const known = { ...settled, ...given };
  const at = (name: Name) => ({ old: labOf(parsed(was[name])), now: labOf(parsed(known[name] ?? was[name])) });
  const ramp = GREYS.filter((name) => given[name] !== undefined || name === "ink" || name === "fore").map(at).sort((x, y) => x.old.l - y.old.l);
  const accents = ACCENTS.map(at);
  const exact = new Map(COLOURS.flatMap((name) => (known[name] === undefined ? [] : [[was[name].toLowerCase(), parsed(known[name])] as const])));

  const grey = (c: Lab): Lab => {
    const found = ramp.findIndex((s) => s.old.l >= c.l);
    const above = found === -1 ? ramp.length - 1 : Math.max(found, 1);
    const [low, high] = [ramp[above - 1]!, ramp[above]!];
    const t = (c.l - low.old.l) / (high.old.l - low.old.l);
    const move = (key: keyof Lab) => c[key] + (low.now[key] - low.old[key]) * (1 - t) + (high.now[key] - high.old[key]) * t;
    return { l: Math.min(1, Math.max(0, move("l"))), a: move("a"), b: move("b") };
  };

  return (rgb: Rgb): Rgb => {
    const name = hex(rgb);
    const same = exact.get(name);
    if (same) return same;
    if (name === "#000000") return rgb;
    const c = labOf(rgb);
    if (chroma(c) < GREY_CHROMA) return rgbOf(grey(c));
    const near = accents.filter((x) => between(hue(x.old), hue(c)) < SAME_HUE).sort((x, y) => between(hue(x.old), hue(c)) - between(hue(y.old), hue(c)))[0];
    if (!near) return rgb;
    const size = (chroma(c) * chroma(near.now)) / chroma(near.old);
    const turn = ((hue(c) + hue(near.now) - hue(near.old)) * Math.PI) / 180;
    const l = Math.abs(c.l - near.old.l) < SAME_LIGHT ? c.l + near.now.l - near.old.l : grey(c).l;
    return rgbOf({ l, a: size * Math.cos(turn), b: size * Math.sin(turn) });
  };
}

function settle(given: Colours, was: Record<Name, string>): Colours {
  const map = mapper(given, was);
  const colour = (name: Name) => given[name] ?? hex(map(parsed(was[name])));
  const end = labOf(parsed(colour("fore"))).l;
  return Object.fromEntries(
    SETTLED.flatMap((name) => {
      if (given[name] !== undefined) return [];
      const from = labOf(parsed(colour(name)));
      const steps = Array.from({ length: SETTLE_STEPS + 1 }, (_, i) => hex(rgbOf({ ...from, l: from.l + ((end - from.l) * i) / SETTLE_STEPS })));
      const readable = steps.findIndex((c) => (READ_ON[name] ?? []).every((on) => contrast(c, colour(on)) >= AA));
      return readable > 0 ? [[name, steps[readable]!]] : [];
    }),
  );
}

function build(given: ThemeFile, text: string): Theme | string {
  const was = defaults();
  const map = mapper(given, was, settle(given, was));
  const colour = (name: Name) => given[name] ?? hex(map(parsed(was[name])));
  for (const name of COLOURS)
    for (const on of READ_ON[name] ?? []) {
      const ratio = contrast(colour(name), colour(on));
      const isOwn = [name, on].some((n) => n !== "ink" && n !== "fore" && given[n] !== undefined);
      if (ratio < AA && !isOwn) return tr(`ink กับ fore ใกล้กันเกินไป (${contrast(colour("ink"), colour("fore")).toFixed(1)}) จนสีตัวหนังสือที่เหลืออ่านไม่ออก: เลือกให้ต่างกันมากขึ้น อย่างน้อยประมาณ ${APART}`, `ink and fore are too close (${contrast(colour("ink"), colour("fore")).toFixed(1)}) for the other text colours to be read: pick two that are further apart, about ${APART} or more`);
      if (ratio < AA) return tr(`${name} บน ${on} อ่านไม่ออก: ${colour(name)} บน ${colour(on)} ได้ ${ratio.toFixed(1)} ต้องอย่างน้อย ${AA}`, `${name} cannot be read on ${on}: ${colour(name)} on ${colour(on)} is ${ratio.toFixed(1)}, and it has to be at least ${AA}`);
    }
  const isLight = luminance(parsed(colour("ink"))) > luminance(parsed(colour("fore")));
  const literal = (found: string) => {
    const c = channels(found);
    if (!c) return found;
    if (isLight && c[0] + c[1] + c[2] === 0) return `rgb(0 0 0/${Math.round((c[3] / 255) * LIGHT_SHADOW * 100) / 100})`;
    const [r, g, b] = map([c[0], c[1], c[2]]);
    const alpha = /\/\s*([\d.]+%?)/.exec(found)?.[1] ?? (c[3] < 255 ? String(Math.round((c[3] / 255) * 1_000) / 1_000) : null);
    return alpha === null ? hex([r, g, b]) : `rgb(${r} ${g} ${b}/${alpha})`;
  };
  return {
    sign: Bun.hash(text).toString(36),
    ink: colour("ink"),
    isLight,
    recolour: (css) =>
      css.replace(RULE, (rule, selector: string, body: string) => {
        if (selector.includes(DRAWN_ON_FACES)) return rule;
        const own = given.rain ? body.replace(/--rain:[^;}]+/, `--rain:linear-gradient(90deg,${given.rain.join(",")})`) : body;
        return `${selector}{${own.split(";").map((d) => (KEPT.test(d) ? d : d.replace(LITERAL, literal))).join(";")}}`;
      }),
  };
}

export function readTheme(): { theme: Theme | null; bad: string | null } {
  if (!existsSync(THEME_FILE)) return { theme: null, bad: null };
  const text = readFileSync(THEME_FILE, "utf8");
  const file = (() => {
    try {
      return ThemeFile.safeParse(JSON.parse(text));
    } catch {
      return null;
    }
  })();
  if (!file) return { theme: null, bad: tr("ไม่ใช่ JSON", "is not JSON") };
  if (!file.success) return { theme: null, bad: file.error.issues.map((i) => `${i.path.join(".")} ${i.message}`.trim()).join("; ") };
  const theme = build(file.data, text);
  if (typeof theme === "string") return { theme: null, bad: theme };
  const unknown = Object.keys(z.record(z.string(), z.unknown()).parse(JSON.parse(text))).filter((name) => !Object.hasOwn(ThemeFile.shape, name));
  return { theme, bad: unknown.length ? tr(`ไม่รู้จัก ${unknown.join(", ")} จึงข้ามไป สีอื่นใช้ตามปกติ`, `${unknown.join(", ")} is not a colour here, so it was left out; the others are used`) : null };
}
