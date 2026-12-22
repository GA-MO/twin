import { type CSSProperties, useEffect, useRef } from "react";
import type { FaceLook } from "../../lib/profile.ts";
import { useMe } from "../me.ts";
import { followMouse } from "./gaze.ts";

export type Who = "twin" | "worker" | "agent";
export type Mood = "look" | "work" | "ask" | "stuck" | "listen" | "quiet" | "done";

type Tone = "live" | "rain" | "amber" | "grey";

const EYES = { twin: { y: 39, gap: 5.5, lid: 3 }, worker: { y: 33, gap: 9, lid: 4.5 }, agent: { y: 33, gap: 9, lid: 4.5 } };
const AWAKE: Mood[] = ["look", "work", "ask", "stuck", "listen"];

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.target instanceof HTMLElement) e.target.dataset["away"] = e.isIntersecting ? "" : "yes";
});

const offsetOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4300, 7) / 1000;

function toneOf(who: Who, mood: Mood): Tone {
  if (mood === "done") return "grey";
  if (who === "twin") return "rain";
  return who === "worker" && (mood === "ask" || mood === "stuck") ? "rain" : "live";
}

function Eyes({ who, mood, look }: { who: Who; mood: Mood; look: FaceLook }) {
  const { y, gap, lid } = EYES[who];
  return [-1, 1].map((side) => {
    const x = 32 + side * gap;
    if (mood === "done") return <path key={side} d={`M${x - lid} ${y + 1}q${lid} ${lid + 0.5} ${2 * lid} 0`} />;
    if (mood === "quiet" || mood === "stuck") return <rect key={side} x={x - 3.5} y={y - 1} width={7} height={6} rx={3} />;
    return (
      <g key={side}>
        <rect x={x - 3.2} y={y - 6.2} width={6.4} height={12.4} rx={3.2} />
        {look === "candy" && <circle cx={x - 0.7} cy={y - 3.4} r={1.3} />}
      </g>
    );
  });
}

type FaceProps = { who: Who; mood: Mood; size: number; id: string; isLow?: boolean; look?: FaceLook };

export function Face({ who, mood, size, id, isLow = false, look: only }: FaceProps) {
  const el = useRef<HTMLSpanElement>(null);
  const me = useMe();
  const look = only ?? me.look;
  const isAwake = AWAKE.includes(mood);
  useEffect(() => {
    const e = el.current;
    if (!isAwake || !e) return;
    seen.observe(e);
    const unfollow = followMouse(e);
    return () => {
      seen.unobserve(e);
      unfollow();
    };
  }, [isAwake]);
  const style: CSSProperties & Record<`--${string}`, string> = { "--s": `${size}px`, "--at": `-${offsetOf(id)}s` };
  return (
    <span ref={el} className={`face ${look} ${who} ${mood}`} style={style} aria-hidden="true">
      <span className="bob">
        <img className="body" src={`/faces/${look}-${who}-${isLow && who === "worker" ? "amber" : toneOf(who, mood)}.webp`} alt="" draggable={false} />
        <svg viewBox="0 0 64 64" className="eyes">
          <Eyes who={who} mood={mood} look={look} />
        </svg>
      </span>
      {(mood === "ask" || mood === "stuck") && <i>!</i>}
    </span>
  );
}
