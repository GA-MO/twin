import { type ReactNode, useEffect, useState } from "react";
import type { Outcome } from "../../lib/actions.ts";
import type { AskWindow } from "../../lib/web/types.ts";
import { undo, useHeld } from "../feed.ts";
import { AskOwner } from "./AskOwner.tsx";

const BAR_MS = 6_000;

export type Bar = { id: string; text: string; label?: string; press?: () => void };

export function BarLine({ bar, close }: { bar: Bar; close(): void }) {
  useEffect(() => {
    const t = setTimeout(close, BAR_MS);
    return () => clearTimeout(t);
  }, []);
  const { press } = bar;
  return (
    <div className="bar-line" role="status">
      <span>{bar.text}</span>
      {press && (
        <button className="link" onClick={() => (press(), close())}>
          {bar.label}
        </button>
      )}
    </div>
  );
}

function HeldLine({ run, close }: { run: string; close(): void }) {
  const sent = useHeld(run);
  const isOver = !sent || sent.state === "sent";
  useEffect(() => {
    if (isOver) close();
  }, [isOver]);
  if (isOver) return null;
  return (
    <div className="bar-line" role="status">
      <span>
        {sent.state === "failed" ? sent.why : `${sent.state === "held" ? "Sending in a moment" : "Sending"}: ${sent.label}`}
      </span>
      {sent.state !== "sending" && (
        <button className="link" onClick={() => undo(run)}>
          {sent.state === "held" ? "Undo" : "OK"}
        </button>
      )}
    </div>
  );
}

type Asked = { ask: AskWindow; answer(outcome: Outcome): void };

export function useAsks(): { ask(window: AskWindow): Promise<Outcome>; say(bar: Omit<Bar, "id">): void; bars: ReactNode; dialog: ReactNode } {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [held, setHeld] = useState<string[]>([]);
  const [bars, setBars] = useState<Bar[]>([]);
  return {
    ask: (window) => {
      if (asked) return Promise.resolve({ state: "failed", why: "Another question is open." });
      return new Promise((resolve) => setAsked({ ask: window, answer: resolve }));
    },
    say: (bar) => setBars((all) => [...all.slice(-2), { ...bar, id: crypto.randomUUID() }]),
    dialog: asked && (
      <AskOwner
        ask={asked.ask}
        answer={asked.answer}
        close={() => setAsked(null)}
        hold={(run) => setHeld((all) => [...all.filter((r) => r !== run), run])}
      />
    ),
    bars: (
      <>
        {held.map((run) => (
          <HeldLine key={run} run={run} close={() => setHeld((all) => all.filter((r) => r !== run))} />
        ))}
        {bars.map((bar) => (
          <BarLine key={bar.id} bar={bar} close={() => setBars((all) => all.filter((b) => b.id !== bar.id))} />
        ))}
      </>
    ),
  };
}
