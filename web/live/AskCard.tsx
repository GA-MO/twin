import type { ChatAsk } from "../../lib/web/types.ts";
import { duration, plural } from "../format.ts";
import { chatLink } from "../me.ts";

const OPEN: Record<ChatAsk["kind"], string> = { question: "Answer in Claude", plan: "Read the plan in Claude", permission: "Open the chat", error: "Open the chat" };

export function AskCard({ ask, now }: { ask: ChatAsk; now: number }) {
  const waited = now - ask.at;
  return (
    <div className="say">
      <time>{waited < 60_000 ? "Just asked" : `Waiting ${duration(waited)}`}</time>
      <p title={ask.text}>{ask.text}</p>
      {ask.more > 0 && <span>And {plural(ask.more, "more question")}.</span>}
      {ask.desktopId ? (
        <a className="btn main" href={chatLink(ask.desktopId)}>
          {OPEN[ask.kind]}
        </a>
      ) : (
        <span>This chat is in a terminal.</span>
      )}
    </div>
  );
}
