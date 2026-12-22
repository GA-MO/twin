import type { OpenRun, ChatName } from "./read.ts";
import type { Chat, LiveData } from "./types.ts";

export const NO_CHAT = "none";

export function liveData(runs: OpenRun[], nameOf: (session: string) => ChatName): LiveData {
  const chats = new Map<string, Chat>();
  for (const { view, job } of runs) {
    const id = view.owner ?? NO_CHAT;
    const chat = chats.get(id) ?? { id, ...(view.owner ? nameOf(view.owner) : { name: "Started without a chat", isOpen: false }), jobs: [] };
    chat.jobs.push(job);
    chats.set(id, chat);
  }
  return { chats: [...chats.values()] };
}
