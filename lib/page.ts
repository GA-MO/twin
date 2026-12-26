import { z } from "zod";
import type { ActionName, Do, Outcome } from "./actions.ts";
import type { EventName, EventOf, OwnEventName } from "./events.ts";
import type { OpenName } from "./open/index.ts";

export const SourceValue = z.object({
  value: z.unknown(),
  at: z.number().nullable(),
  looked: z.number().nullable(),
  failed: z.object({ why: z.string(), since: z.number() }).nullable(),
});
export type SourceValue = z.infer<typeof SourceValue>;

export type SourceContext = { now: Date; secret(name: string): Promise<string | null> };
type HowOften = { everyMinutes: number; everySeconds?: never } | { everySeconds: number; everyMinutes?: never };
type RunSource = HowOften & { timeoutSeconds?: number; run(ctx: SourceContext): Promise<unknown>; ask?: never; shape?: never };
type AskSource = { everyMinutes?: number; everySeconds?: never; ask: string; shape: z.ZodType; run?: never; timeoutSeconds?: never };
export type Source = RunSource | AskSource;
export type Store = { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<Outcome>; remove(key: string): Promise<Outcome> };
export type Twin = { store: Store; do: Do; send(name: string, data?: unknown): Promise<Outcome> };
export type ModContext = SourceContext & { twin: Twin };
export type OwnAction = { label?: string; confirm?: boolean; run(input: unknown, ctx: ModContext): Promise<unknown> };
type Handler<E extends EventName | OwnEventName> = (event: EventOf<E>, ctx: ModContext) => unknown;

export type Page = {
  title: string;
  uses?: readonly OpenName[];
  can?: readonly ActionName[];
  sources?: Record<string, Source>;
  on?: { [E in EventName]?: Handler<E> } & { [E in OwnEventName]?: Handler<E> };
  actions?: Record<string, OwnAction>;
};

export const definePage = (page: Page) => page;
