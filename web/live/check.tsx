import "../tokens.css";
import "./face.css";
import "./check.css";
import { useLayoutEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import type { Mood, OwnLook, Who } from "../../lib/looks.ts";
import { characterOf, MeContext, NOBODY } from "../me.ts";
import { Face } from "./Face.tsx";

const MOODS: Mood[] = ["look", "ask", "quiet", "done"];
const RESTING_MS = 1000;
const HOPS: { mood: Mood; at: number[] }[] = [
  { mood: "ask", at: [170, 310, 485, 790] },
  { mood: "work", at: [0, 150, 270, 400] },
];
const SIZES: [Who, number][] = [["twin", 200], ["worker", 120], ["agent", 120], ["twin", 30], ["worker", 30]];

const look = (await fetch("/look.json").then((r) => r.json())) as OwnLook;
const me = { ...NOBODY, look: look.id, looks: [look] };
const { name, helper } = characterOf(look.id, me.looks);

function At({ ms, who, mood, size }: { ms: number; who: Who; mood: Mood; size: number }) {
  const el = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    for (const a of el.current?.getAnimations({ subtree: true }) ?? []) {
      a.pause();
      a.currentTime = ms;
    }
  }, []);
  return (
    <span ref={el}>
      <Face who={who} mood={mood} size={size} id={`${who} ${mood} ${size} ${ms}`} />
    </span>
  );
}

createRoot(document.getElementById("app")!).render(
  <MeContext value={me}>
    <main className="check">
      <h1>
        {name} with {helper}
      </h1>
      {MOODS.map((mood) => (
        <section key={mood}>
          <h2>{mood}</h2>
          {SIZES.map(([who, size]) => (
            <At key={`${who} ${size}`} ms={RESTING_MS} who={who} mood={mood} size={size} />
          ))}
        </section>
      ))}
      {HOPS.map(({ mood, at }) => (
        <section key={mood} className="hop">
          <h2>{mood}, moving</h2>
          {(["twin", "worker"] as const).map((who) => at.map((ms) => <At key={`${who} ${ms}`} ms={ms} who={who} mood={mood} size={84} />))}
        </section>
      ))}
    </main>
  </MeContext>,
);
