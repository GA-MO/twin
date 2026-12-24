import type { ModAsking } from "../../lib/web/types.ts";
import { useMe } from "../me.ts";
import { dropAsk, openAsk } from "./doing.ts";
import { useAsks } from "./useAsks.tsx";

export function ClosedAsks() {
  const { mods, canAct } = useMe();
  const { ask, say, bars, dialog } = useAsks();
  const [first, ...rest] = mods.asks;

  const look = async ({ id }: ModAsking) => {
    const result = await openAsk(id);
    if (result.kind !== "ask") {
      if (result.kind === "done" && result.outcome.state === "failed") say({ text: result.outcome.why });
      return void dropAsk(id);
    }
    const outcome = await ask(result.ask);
    if (outcome.state !== "failed") await dropAsk(id);
  };

  return (
    <>
      <div className="notices">
        {first && canAct && (
          <div className="bar-line asks-you" role="status">
            <span>
              {first.title} asks you to {first.wants}
              {rest.length > 0 && `, and ${rest.length} more`}.
            </span>
            <button className="link" onClick={() => void look(first)}>
              Look
            </button>
            <button className="link quiet" onClick={() => void dropAsk(first.id)}>
              Not now
            </button>
          </div>
        )}
        {bars}
      </div>
      {dialog}
    </>
  );
}
