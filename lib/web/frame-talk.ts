import type { Outcome } from "../actions.ts";

export const PICKED = ["all", "words", "picture", "button", "link", "field", "part"] as const;
export type Picked = { kind: (typeof PICKED)[number]; words: string; near: string; nth: number; of: number; widget: string; title: string };
export type FrameError = { why: string; where: string; isFatal: boolean; isLost?: boolean };
export type FromFrame =
  | { twin: "ready" }
  | { twin: "loaded" }
  | { twin: "when"; events: string[] }
  | { twin: "do"; id: number; action: string; input: unknown }
  | { twin: "path"; path: string }
  | { twin: "keep"; id: number; key: string; value?: unknown }
  | ({ twin: "picked" } & Picked)
  | { twin: "unpointed" }
  | { twin: "writing"; isOn: boolean }
  | { twin: "add" }
  | { twin: "arranging"; isOn: boolean | null }
  | ({ twin: "error" } & FrameError);

export type FrameEvent = { id: string; name: string; at: number } & Record<string, unknown>;
export type Kept = { set: Record<string, unknown>; gone: string[]; isAll: boolean };
export type ToFrame = ({ twin: "store" } & Kept) | { twin: "data"; data: Record<string, unknown> } | { twin: "point"; isOn: boolean } | { twin: "arrange"; isOn: boolean; acts: boolean } | { twin: "path"; path: string } | { twin: "event"; event: FrameEvent } | { twin: "answer"; id: number; outcome: Outcome };

const TEXT_MAX = 4_000;
const count = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 && v < 1_000 ? v : 1);
const text = (v: unknown, max = TEXT_MAX) => (typeof v === "string" ? v.slice(0, max) : "");

export function heardFrom(raw: unknown): FromFrame | null {
  if (raw === null || typeof raw !== "object" || !("twin" in raw)) return null;
  const m: Record<string, unknown> = { ...raw };
  switch (m["twin"]) {
    case "ready":
      return { twin: "ready" };
    case "loaded":
      return { twin: "loaded" };
    case "when":
      return Array.isArray(m["events"]) ? { twin: "when", events: m["events"].filter((e) => typeof e === "string").slice(0, 100) } : null;
    case "do":
      return typeof m["id"] === "number" ? { twin: "do", id: m["id"], action: text(m["action"], 100), input: m["input"] } : null;
    case "keep":
      return typeof m["id"] === "number" ? { twin: "keep", id: m["id"], key: text(m["key"], 100), value: m["value"] } : null;
    case "picked":
      return { twin: "picked", kind: PICKED.find((k) => k === m["kind"]) ?? "part", words: text(m["words"], 1_000), near: text(m["near"], 1_000), nth: count(m["nth"]), of: count(m["of"]), widget: text(m["widget"], 100), title: text(m["title"], 200) };
    case "unpointed":
      return { twin: "unpointed" };
    case "writing":
      return { twin: "writing", isOn: m["isOn"] === true };
    case "add":
      return { twin: "add" };
    case "arranging":
      return { twin: "arranging", isOn: typeof m["isOn"] === "boolean" ? m["isOn"] : null };
    case "path":
      return { twin: "path", path: text(m["path"], 500) };
    case "error":
      return { twin: "error", why: text(m["why"]), where: text(m["where"], 300), isFatal: m["isFatal"] === true, isLost: m["isLost"] === true };
    default:
      return null;
  }
}
