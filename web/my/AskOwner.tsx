import { useEffect, useRef, useState } from "react";
import type { Outcome } from "../../lib/actions.ts";
import type { AskWindow } from "../../lib/web/types.ts";
import { Face } from "../live/Face.tsx";
import { useMe } from "../me.ts";
import { perform } from "./doing.ts";

const READY_MS = 450;
const CLOSE_MS = 180;

type Props = { ask: AskWindow; answer(outcome: Outcome): void; close(): void; hold(run: string): void };

export function AskOwner({ ask, answer, close, hold }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { folder } = useMe();
  const [isReady, setReady] = useState(false);
  const [state, setState] = useState<{ is: "asking" } | { is: "doing" } | { is: "failed"; why: string }>({ is: "asking" });

  useEffect(() => {
    dialog.current?.showModal();
    dialog.current?.focus();
    const t = setTimeout(() => setReady(true), READY_MS);
    return () => clearTimeout(t);
  }, []);

  const leave = async () => {
    dialog.current?.close();
    await new Promise((done) => setTimeout(done, CLOSE_MS));
    close();
  };
  const yes = async () => {
    const { then } = ask;
    if (then.kind === "reply") {
      const sent = perform(then, folder);
      hold(then.body.run);
      await leave();
      return answer(await sent);
    }
    setState({ is: "doing" });
    const outcome = await perform(then, folder);
    if (outcome.state === "failed") return setState({ is: "failed", why: outcome.why });
    await leave();
    answer(outcome);
  };
  const no = async () => {
    await leave();
    answer(state.is === "failed" ? { state: "failed", why: state.why } : { state: "declined" });
  };

  return (
    <dialog
      ref={dialog}
      tabIndex={-1}
      className="ask-owner"
      aria-labelledby="ask-title"
      onCancel={(e) => {
        e.preventDefault();
        if (state.is !== "doing") void no();
      }}
    >
      <Face who={ask.face === null ? "twin" : "worker"} mood={state.is === "doing" ? "work" : "ask"} size={62} id={ask.face ?? "ask"} />
      <h2 id="ask-title">{ask.title}</h2>
      <p>
        {ask.from !== null && `${ask.from} asks for this. `}
        {ask.body}
      </p>
      {ask.quote && <blockquote>{ask.quote}</blockquote>}
      {state.is === "failed" && (
        <p className="why" role="alert">
          {state.why}
        </p>
      )}
      <footer>
        <button className="btn" disabled={state.is === "doing"} onClick={() => void no()}>
          {state.is === "failed" ? "Close" : "Not now"}
        </button>
        {state.is !== "failed" && (
          <button className="btn main" disabled={!isReady || state.is === "doing"} onClick={() => void yes()}>
            {state.is === "doing" ? "Doing it" : ask.yes}
          </button>
        )}
      </footer>
    </dialog>
  );
}
