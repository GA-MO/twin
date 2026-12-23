import { z } from "zod";
import { shorten, toolWords } from "./doing.ts";
import type { ChatAsk } from "./types.ts";

const Block = z.looseObject({ type: z.string() });
const Row = z.looseObject({
  type: z.enum(["user", "assistant"]),
  timestamp: z.string().optional(),
  isMeta: z.boolean().nullish(),
  isSidechain: z.boolean().nullish(),
  isApiErrorMessage: z.boolean().nullish(),
  message: z.looseObject({ id: z.string().optional(), content: z.union([z.string(), z.array(Block)]) }),
});
const Result = z.looseObject({ type: z.literal("tool_result"), tool_use_id: z.string() });
const Text = z.looseObject({ type: z.literal("text"), text: z.string() });
const Call = z.looseObject({ type: z.literal("tool_use"), id: z.string(), name: z.string(), input: z.record(z.string(), z.unknown()) });
const Questions = z.looseObject({ questions: z.array(z.looseObject({ question: z.string() })).min(1) });
const Plan = z.looseObject({ plan: z.string() });
const Offer = z.looseObject({ initiation: z.literal("offer"), title: z.string() });
const WrapUp = z.looseObject({ ask: z.string() });

type Content = z.infer<typeof Row>["message"]["content"];
type CallBlock = z.infer<typeof Call>;
export type OpenAsk = Omit<ChatAsk, "desktopId">;
export type ChatStatus = "busy" | "idle" | "waiting";

const ROW = /"type":"(?:user|assistant)"/;
const OWN_COMMAND = /^<(?:command-name|command-message|local-command-)/;
const PICTURE = /^\[Image/;
const WRAP_UP = "__wrap_up";
const NEEDS_LOOK: Omit<OpenAsk, "at"> = { kind: "permission", text: "It needs your OK to go on.", more: 0 };

function rowOf(line: string): z.infer<typeof Row> | null {
  if (!ROW.test(line)) return null;
  try {
    return Row.safeParse(JSON.parse(line)).data ?? null;
  } catch {
    return null;
  }
}

const blocksOf = (content: Content) => (typeof content === "string" ? [] : content);
const wordsIn = (content: Content) => (typeof content === "string" ? content : content.flatMap((b) => Text.safeParse(b).data?.text ?? []).join("\n")).trim();
const firstLine = (text: string) => shorten(text.split("\n").find((l) => l.trim()) ?? "");

function askedBy({ name, input }: CallBlock): Omit<OpenAsk, "at"> | null {
  if (name === "AskUserQuestion") {
    const [first, ...rest] = Questions.safeParse(input).data?.questions ?? [];
    return first ? { kind: "question", text: first.question, more: rest.length } : null;
  }
  if (name === "ExitPlanMode") return { kind: "plan", text: ["It has a plan for you to approve", firstLine(Plan.safeParse(input).data?.plan ?? "")].filter(Boolean).join(": "), more: 0 };
  const offer = name.endsWith("__start_session") ? Offer.safeParse(input).data : undefined;
  return offer ? { kind: "question", text: `Start a new session for “${offer.title}”?`, more: 0 } : null;
}

function pendingAsk(calls: CallBlock[], status: ChatStatus): Omit<OpenAsk, "at"> | null {
  for (const call of calls) {
    const asked = askedBy(call);
    if (asked) return asked;
  }
  if (status !== "waiting") return null;
  const [only, ...others] = calls;
  const step = only && !others.length ? toolWords(only.name, only.input) : null;
  return step ? { kind: "permission", text: `It needs your OK for this step: ${shorten(step)}`, more: 0 } : NEEDS_LOOK;
}

export function openAskIn(newestFirst: Iterable<string>, status: ChatStatus): OpenAsk | null {
  const answered = new Set<string>();
  const pending: CallBlock[] = [];
  let at = 0;
  let hasReplied = false;
  let batch: { id: string | undefined } | null = null;
  for (const line of newestFirst) {
    const row = rowOf(line);
    if (!row || row.isSidechain) continue;
    const { content } = row.message;
    if (row.type === "user") {
      const results = blocksOf(content).flatMap((b) => Result.safeParse(b).data?.tool_use_id ?? []);
      for (const id of results) answered.add(id);
      const words = wordsIn(content);
      if (results.length || (row.isMeta && PICTURE.test(words))) continue;
      if (hasReplied || !(row.isMeta || OWN_COMMAND.test(words))) break;
      continue;
    }
    at ||= Date.parse(row.timestamp ?? "") || 0;
    if (status === "idle" && row.isApiErrorMessage && !hasReplied) return { kind: "error", text: `It stopped on an error. ${wordsIn(content)}`, more: 0, at };
    hasReplied = true;
    const calls = blocksOf(content).flatMap((b) => Call.safeParse(b).data ?? []);
    if (status !== "idle") {
      if (!calls.length) continue;
      batch ??= { id: row.message.id };
      if (batch.id !== row.message.id) break;
      pending.unshift(...calls.filter((c) => !answered.has(c.id)));
      continue;
    }
    for (const { name, input } of calls.toReversed()) {
      if (!name.endsWith(WRAP_UP)) continue;
      const ask = WrapUp.safeParse(input).data?.ask.trim();
      return ask ? { kind: "question", text: ask, more: 0, at: Date.parse(row.timestamp ?? "") || at } : null;
    }
  }
  const ask = status === "idle" ? null : pendingAsk(pending, status);
  return ask && { ...ask, at };
}
