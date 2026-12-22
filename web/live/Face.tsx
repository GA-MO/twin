import { type CSSProperties, useEffect, useId, useRef } from "react";
import { followMouse } from "./gaze.ts";

export type Who = "twin" | "worker" | "agent";
export type Mood = "look" | "work" | "ask" | "stuck" | "listen" | "quiet" | "done";

const RAIN = [
  [0, "#ff5f6d"],
  [0.18, "#ffb347"],
  [0.34, "#f9e45b"],
  [0.5, "#54d68a"],
  [0.66, "#4fb3ff"],
  [0.83, "#8a6cff"],
  [1, "#e66bd6"],
] as const;

const SHAPE = {
  twin: <path d="M32 11 56 51 8 51Z" strokeWidth={6} strokeLinejoin="round" />,
  worker: <rect x={8} y={10} width={48} height={46} rx={15} strokeWidth={5} />,
  agent: <circle cx={32} cy={33} r={24} strokeWidth={5} />,
};
const EYES = { twin: { y: 39, gap: 5.5, lid: 3 }, worker: { y: 33, gap: 9, lid: 4.5 }, agent: { y: 33, gap: 9, lid: 4.5 } };
const AWAKE: Mood[] = ["look", "work", "ask", "stuck", "listen"];

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.target instanceof HTMLElement) e.target.dataset["away"] = e.isIntersecting ? "" : "yes";
});

const offsetOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4300, 7) / 1000;

function Eyes({ who, mood }: { who: Who; mood: Mood }) {
  const { y, gap, lid } = EYES[who];
  return [-1, 1].map((side) => {
    const x = 32 + side * gap;
    if (mood === "done") return <path key={side} d={`M${x - lid} ${y + 1}q${lid} ${lid + 0.5} ${2 * lid} 0`} />;
    return mood === "quiet" || mood === "stuck" ? <rect key={side} x={x - 3.5} y={y - 1} width={7} height={6} rx={3} /> : <rect key={side} x={x - 3} y={y - 6} width={6} height={12} rx={3} />;
  });
}

export function Face({ who, mood, size, id }: { who: Who; mood: Mood; size: number; id: string }) {
  const el = useRef<HTMLSpanElement>(null);
  const rain = useId();
  const isAwake = AWAKE.includes(mood);
  const isRain = mood === "ask" || mood === "stuck" || (who === "twin" && mood !== "done");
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
    <span ref={el} className={`face ${who} ${mood}`} style={style} aria-hidden="true">
      <span className="bob">
        <svg viewBox="0 0 64 64">
          {isRain && (
            <linearGradient id={rain} x1={4} y1={60} x2={60} y2={6} gradientUnits="userSpaceOnUse">
              {RAIN.map(([at, colour]) => (
                <stop key={at} offset={at} stopColor={colour} />
              ))}
            </linearGradient>
          )}
          <g className="body" style={isRain ? { stroke: `url(#${rain})` } : undefined}>
            {SHAPE[who]}
          </g>
        </svg>
        <svg viewBox="0 0 64 64" className="eyes">
          <Eyes who={who} mood={mood} />
        </svg>
      </span>
      {(mood === "ask" || mood === "stuck") && <i>!</i>}
    </span>
  );
}
