import type { Engine } from "../../lib/web/types.ts";

export type Offer = "none" | "new" | "seen" | "updated";

export function offerOf({ version, next }: Engine, { offered, from }: { offered: string | null; from: string | null }): Offer {
  if (from !== null && from !== version) return "updated";
  if (!next) return "none";
  return next.version !== null && next.version !== offered ? "new" : "seen";
}

export function changeOf(change: string): { head: string; more: string | null } {
  const [, head = change, more = null] = change.match(/^(.+?[.!?])\s+(?=\p{Lu})(.+)$/su) ?? [];
  return { head: head.replace(/\.$/, ""), more };
}
