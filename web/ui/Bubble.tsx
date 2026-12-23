import { useState } from "react";
import type { Spoken } from "../../lib/web/types.ts";
import { Face, type Who } from "../live/Face.tsx";

const LONG = 260;

export type Speaker = Who | "you" | null;

const plain = (text: string): Spoken => ({ text, list: [] });

function Speaks({ from }: { from: Speaker }) {
  if (from === null) return <span />;
  if (from === "you") return <span className="me">You</span>;
  return <Face who={from} mood={from === "twin" ? "look" : "listen"} size={30} id={from} />;
}

export function Bubble({ from, title, said, isWhole = false, isLate = false }: { from: Speaker; title?: string; said: Spoken | string; isWhole?: boolean; isLate?: boolean }) {
  const { text, list } = typeof said === "string" ? plain(said) : said;
  const isLong = !isWhole && [text, ...list].join(" ").length > LONG;
  const [isOpen, setOpen] = useState(false);
  return (
    <section className={`bubble ${from === "worker" ? "" : "reply"} ${isLate ? "late" : ""}`}>
      <Speaks from={from} />
      <div>
        {title && <p className="deed">{title}</p>}
        <div className={isLong && !isOpen ? "cut" : ""}>
          {text && <p>{text}</p>}
          {list.length > 0 && (
            <ol>
              {list.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          )}
        </div>
        {isLong && (
          <button className="link" onClick={() => setOpen(!isOpen)}>
            {isOpen ? "Show less" : "Show all"}
          </button>
        )}
      </div>
    </section>
  );
}
