import type { z } from "zod";
import { tr } from "../lang.ts";
import { redact } from "../transcript.ts";
import { createReader, type Reader } from "../web/read.ts";
import about from "./about.ts";
import { type Collected, collectorSource, isOpenCollector } from "./collectors.ts";
import days from "./days.ts";
import decisions from "./decisions.ts";
import type { OpenContext, OpenSource } from "./define.ts";
import disk from "./disk.ts";
import growth from "./growth.ts";
import inbox from "./inbox.ts";
import jobs from "./jobs.ts";
import meetings from "./meetings.ts";
import news from "./news.ts";
import notes from "./notes.ts";
import packages from "./packages.ts";
import projects from "./projects.ts";
import repeats from "./repeats.ts";
import todo from "./todo.ts";
import update from "./update.ts";

export const OPEN = { todo, jobs, projects, notes, meetings, growth, decisions, days, news, packages, disk, repeats, inbox, about, update };
type Named = { [N in keyof typeof OPEN]: z.infer<(typeof OPEN)[N]["schema"]> };
export type OpenName = keyof Named | `collector:${string}`;
export type OpenData<N extends OpenName> = N extends keyof Named ? Named[N] : Collected;

const COLLECTOR = "collector:";
const isNamed = (name: string): name is keyof Named => Object.hasOwn(OPEN, name);
export const isOpenName = (name: string): name is OpenName => isNamed(name) || (name.startsWith(COLLECTOR) && isOpenCollector(name.slice(COLLECTOR.length)));
export const sourceOf = (name: OpenName): OpenSource<unknown> => (isNamed(name) ? OPEN[name] : collectorSource(name.slice(COLLECTOR.length)));

function hidden<T>(value: T): T;
function hidden(value: unknown): unknown {
  if (typeof value === "string") return redact(value);
  if (Array.isArray(value)) return value.map(hidden);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, hidden(v)]));
}

let ownReader: Reader | null = null;
const contextNow = (): OpenContext => ({ now: new Date(), reader: () => (ownReader ??= createReader()) });

export async function readOpen<N extends OpenName>(name: N, ctx?: OpenContext): Promise<OpenData<N>>;
export async function readOpen(name: OpenName, ctx: OpenContext = contextNow()): Promise<unknown> {
  if (!isOpenName(name)) throw new Error(tr(`ไม่มีข้อมูลชื่อ ${name} (มี: ${Object.keys(OPEN).join(", ")}, collector:<ชื่อ>)`, `there is no data named ${name} (there are: ${Object.keys(OPEN).join(", ")}, collector:<name>)`));
  const source = sourceOf(name);
  return hidden(source.schema.parse(await source.read(ctx)));
}
