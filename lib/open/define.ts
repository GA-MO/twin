import type { z } from "zod";
import type { Reader } from "../web/read.ts";

export type OpenContext = { now: Date; reader(): Reader };
export type OpenSource<T> = { schema: z.ZodType<T>; everyMs: number; read(ctx: OpenContext): T | Promise<T> };

export const defineOpen = <T>(source: OpenSource<T>) => source;

export const SECONDS = 1_000;
export const MINUTES = 60 * SECONDS;
export const HOURS = 60 * MINUTES;
