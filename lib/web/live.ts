import type { OpenRun, ChatName } from "./read.ts";
import type { Chat, ChatAsk, LiveData } from "./types.ts";

export const NO_CHAT = "none";

export function liveData(runs: OpenRun[], nameOf: (session: string) => ChatName, asks: Map<string, ChatAsk>, seesChats: boolean): LiveData {
  const chats = new Map<string, Chat>();
  const chatOf = (id: string): Chat => {
    const chat = chats.get(id) ?? { id, ...(id === NO_CHAT ? { name: "Started without a chat", isOpen: false } : nameOf(id)), ask: asks.get(id) ?? null, jobs: [] };
    chats.set(id, chat);
    return chat;
  };
  for (const { view, job } of runs) chatOf(view.owner ?? NO_CHAT).jobs.push(job);
  for (const id of asks.keys()) chatOf(id);
  return { chats: [...chats.values()], seesChats };
}
