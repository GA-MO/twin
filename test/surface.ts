import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { ACTIONS } from "../lib/actions.ts";
import { Button } from "../lib/buttons.ts";
import { EVENTS } from "../lib/events.ts";
import { LookFile } from "../lib/look-file.ts";
import { Collected } from "../lib/open/collectors.ts";
import { OPEN } from "../lib/open/index.ts";
import { SourceValue } from "../lib/page.ts";
import { ThemeFile } from "../lib/theme.ts";
import { TabsFile } from "../lib/tabs.ts";
import { FRAME_TOKENS, PROMISED_FILES } from "../lib/web/frame.ts";

export const Surface = z.object({
  gives: z.record(z.string(), z.json()),
  takes: z.record(z.string(), z.json()),
  levels: z.record(z.string(), z.string()),
  tokens: z.array(z.string()),
  kit: z.array(z.string()),
  classes: z.array(z.string()),
  taken: z.array(z.string()),
  files: z.array(z.string()),
});
export type Surface = z.infer<typeof Surface>;

const shapeOf = (schema: z.ZodType, io: "input" | "output") => z.json().parse(JSON.parse(JSON.stringify(z.toJSONSchema(schema, { io, unrepresentable: "any" }))));
const named = (kind: string, all: Record<string, z.ZodType>, io: "input" | "output") => Object.entries(all).map(([name, schema]) => [`${kind} ${name}`, shapeOf(schema, io)] as const);

export const READY = ["back", "bg", "clip1", "clip2", "clip3", "col", "end", "form", "front", "grow", "in", "mid", "mt", "name", "num", "pill", "right", "round", "sorry", "split", "strong", "sub", "white"];
const WIDGETS = join(import.meta.dir, "../web/widgets");
const TWINS = "tw-";
const plainClasses = (css: string) => [...new Set([...css.matchAll(/([^{}]*)\{/g)].flatMap(([, selector = ""]) => (selector.includes("@") ? [] : [...selector.matchAll(/\.([a-zA-Z][\w-]*)/g)].map(([, name = ""]) => name))))].filter((name) => !name.startsWith(TWINS)).sort();

export const surfaceNow = (): Surface => ({
  gives: Object.fromEntries([...named("data", Object.fromEntries(Object.entries(OPEN).map(([name, s]) => [name, s.schema])), "output"), ...named("data", { "collector:<name>": Collected }, "output"), ...named("event", EVENTS, "output"), ...named("source", { "<name>": SourceValue }, "output")]),
  takes: Object.fromEntries([...named("action", Object.fromEntries(Object.entries(ACTIONS).map(([name, a]) => [name, a.input])), "input"), ...named("file", { "look.json": LookFile, "buttons.json": Button, "theme.json": ThemeFile, "tabs.json": TabsFile }, "input")]),
  levels: Object.fromEntries(Object.entries(ACTIONS).map(([name, a]) => [name, a.level])),
  tokens: FRAME_TOKENS.map((t) => `--twin-${t}`),
  kit: new Bun.Transpiler({ loader: "js" }).scan(readFileSync(join(WIDGETS, "kit.js"), "utf8")).exports.sort(),
  files: [...PROMISED_FILES].sort(),
  taken: plainClasses(readFileSync(join(WIDGETS, "base.css"), "utf8")),
  classes: READY.filter((name) => new RegExp(`\\.${name}\\b`).test(readFileSync(join(WIDGETS, "base.css"), "utf8"))),
});

const Shape = z.looseObject({
  type: z.union([z.string().transform((t) => [t]), z.array(z.string())]).optional(),
  properties: z.record(z.string(), z.unknown()).optional(),
  required: z.array(z.string()).optional(),
  items: z.unknown().transform((v) => (typeof v === "boolean" ? undefined : v)).optional(),
  prefixItems: z.array(z.unknown()).optional(),
  anyOf: z.array(z.unknown()).optional(),
  enum: z.array(z.unknown()).optional(),
  maxLength: z.number().optional(),
  maxItems: z.number().optional(),
  maximum: z.number().optional(),
  minLength: z.number().optional(),
  minItems: z.number().optional(),
  minimum: z.number().optional(),
  pattern: z.string().optional(),
  format: z.string().optional(),
  $ref: z.string().optional(),
  $defs: z.record(z.string(), z.unknown()).optional(),
});
type Way = "gives" | "takes";

function tighter(old: z.infer<typeof Shape>, now: z.infer<typeof Shape>, at: string): string[] {
  const most = (["maxLength", "maxItems", "maximum"] as const).filter((k) => (now[k] ?? Infinity) < (old[k] ?? Infinity));
  const least = (["minLength", "minItems", "minimum"] as const).filter((k) => (now[k] ?? -Infinity) > (old[k] ?? -Infinity));
  const spelt = (["pattern", "format"] as const).filter((k) => now[k] !== undefined && now[k] !== old[k]);
  return [...most, ...least, ...spelt].map((k) => `${at} takes less: ${k} was ${old[k] ?? "free"} and is ${now[k]}`);
}

function compare(oldRaw: unknown, newRaw: unknown, at: string, way: Way, defs: { old: Record<string, unknown>; now: Record<string, unknown> }): string[] {
  const open = (raw: unknown, all: Record<string, unknown>) => {
    const s = Shape.parse(raw);
    return s.$ref ? Shape.parse(all[s.$ref.split("/").at(-1) ?? ""]) : s;
  };
  const old = open(oldRaw, defs.old);
  const now = open(newRaw, defs.now);
  const next = (a: unknown, b: unknown, path: string) => compare(a, b, path, way, defs);
  if (old.anyOf || now.anyOf) {
    const [olds, nows] = [old.anyOf ?? [oldRaw], now.anyOf ?? [newRaw]];
    const [each, among] = way === "gives" ? [nows, olds] : [olds, nows];
    return each.flatMap((one) => {
      const tries = among.map((other) => (way === "gives" ? next(other, one, at) : next(one, other, at)));
      return tries.some((t) => !t.length) ? [] : (tries.sort((a, b) => a.length - b.length)[0] ?? []);
    });
  }
  const [wide, narrow] = way === "gives" ? [old.type, now.type] : [now.type, old.type];
  if (wide !== undefined && !(narrow?.every((t) => wide.includes(t)) ?? false)) return [`${at} was ${old.type?.join(" or ") ?? "anything"} and is ${now.type?.join(" or ") ?? "anything"}`];
  const lost = (old.enum ?? []).filter((v) => !(now.enum ?? [v]).includes(v)).map((v) => `${at} lost the value ${JSON.stringify(v)}`);
  const fields = Object.entries(old.properties ?? {}).flatMap(([name, shape]) => {
    const here = now.properties?.[name];
    if (here === undefined) return [`${at}.${name} is gone`];
    const isWeaker = way === "gives" && old.required?.includes(name) && !now.required?.includes(name);
    return [...(isWeaker ? [`${at}.${name} is not always there any more`] : []), ...next(shape, here, `${at}.${name}`)];
  });
  const needed = way === "takes" ? (now.required ?? []).filter((n) => !old.required?.includes(n)).map((n) => `${at}.${n} must be given now`) : [];
  const items = old.items !== undefined && now.items !== undefined ? next(old.items, now.items, `${at}[]`) : [];
  const places = (old.prefixItems ?? []).flatMap((p, i) => (now.prefixItems?.[i] === undefined ? [`${at}[${i}] is gone`] : next(p, now.prefixItems[i], `${at}[${i}]`)));
  return [...lost, ...(way === "takes" ? tighter(old, now, at) : []), ...fields, ...needed, ...items, ...places];
}

export function brokenSince(kept: Surface, now: Surface): string[] {
  const each = (way: Way) =>
    Object.entries(kept[way]).flatMap(([name, shape]) => {
      const here = now[way][name];
      if (here === undefined) return [`${name} is gone`];
      return compare(shape, here, name, way, { old: Shape.parse(shape).$defs ?? {}, now: Shape.parse(here).$defs ?? {} });
    });
  const levels = Object.entries(kept.levels).filter(([name, level]) => now.levels[name] !== undefined && now.levels[name] !== level).map(([name, level]) => `action ${name} was ${level} and is ${now.levels[name]}`);
  return [...each("gives"), ...each("takes"), ...levels, ...kept.tokens.filter((t) => !now.tokens.includes(t)).map((t) => `${t} is gone`), ...kept.kit.filter((n) => !now.kit.includes(n)).map((n) => `kit ${n} is gone`), ...now.taken.filter((c) => !kept.taken.includes(c)).map((c) => `class ${c} is new and can be a name of the owner's: start it with ${TWINS}`), ...kept.classes.filter((c) => !now.classes.includes(c)).map((c) => `class ${c} is gone`), ...kept.files.filter((f) => !now.files.includes(f)).map((f) => `_twin/${f} is gone`)];
}
