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
  isCompactSummary: z.boolean().nullish(),
  origin: z.looseObject({ kind: z.string() }).nullish().catch(null),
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
const SHELL = /^<bash-/;
const RESULT = /"type":"tool_result"/;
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

type Author = "owner" | "command" | "aside" | "machine";

function authorOf(row: z.infer<typeof Row>, words: string): Author {
  if (row.isCompactSummary || SHELL.test(words) || (row.origin?.kind ?? "human") !== "human") return "machine";
  if (row.isMeta) return "aside";
  return OWN_COMMAND.test(words) ? "command" : "owner";
}

const timeOf = (row: z.infer<typeof Row>) => Date.parse(row.timestamp ?? "") || 0;

export function openAskIn(newestFirst: Iterable<string>, status: ChatStatus): OpenAsk | null {
  const answered = new Set<string>();
  const pending: CallBlock[] = [];
  let at = 0;
  let hasReplied = false;
  let hasMovedOn = false;
  let isPastCalls = status === "idle";
  let batch: { id: string | undefined } | null = null;
  let closing: OpenAsk | null = null;
  for (const line of newestFirst) {
    if (isPastCalls && hasReplied && RESULT.test(line)) continue;
    const row = rowOf(line);
    if (!row || row.isSidechain) continue;
    const { content } = row.message;
    at ||= timeOf(row);
    if (row.type === "user") {
      const results = blocksOf(content).flatMap((b) => Result.safeParse(b).data?.tool_use_id ?? []);
      for (const id of results) answered.add(id);
      if (results.length) continue;
      const author = authorOf(row, wordsIn(content));
      if (author === "owner" || (author === "command" && hasReplied)) break;
      if (author !== "machine") continue;
      hasReplied = false;
      hasMovedOn = true;
      continue;
    }
    if (row.isApiErrorMessage && !hasReplied && !hasMovedOn) return { kind: "error", text: `It stopped on an error. ${wordsIn(content)}`, more: 0, at: timeOf(row) };
    hasReplied = true;
    const calls = blocksOf(content).flatMap((b) => Call.safeParse(b).data ?? []);
    if (calls.length && !isPastCalls) {
      batch ??= { id: row.message.id };
      if (batch.id === row.message.id) pending.unshift(...calls.filter((c) => !answered.has(c.id)));
      else isPastCalls = true;
    }
    const wrapUp = calls.findLast((c) => c.name.endsWith(WRAP_UP));
    if (!wrapUp) continue;
    const ask = WrapUp.safeParse(wrapUp.input).data?.ask.trim();
    closing = ask ? { kind: "question", text: ask, more: 0, at: timeOf(row) || at } : null;
    break;
  }
  const blocking = status === "idle" ? null : pendingAsk(pending, status);
  return blocking ? { ...blocking, at } : closing;
}
