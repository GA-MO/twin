import { type CSSProperties, useEffect, useRef } from "react";
import type { FaceLook } from "../../lib/looks.ts";
import { useMe } from "../me.ts";
import { followMouse } from "./gaze.ts";
import { type Body, bodyOf, type Mood, type Who } from "./looks.ts";

export type { Mood, Who } from "./looks.ts";

const AWAKE: Mood[] = ["look", "work", "ask", "stuck", "listen"];

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.target instanceof HTMLElement) e.target.dataset["away"] = e.isIntersecting ? "" : "yes";
});

const offsetOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4300, 7) / 1000;

function Eyes({ body, mood }: { body: Body; mood: Mood }) {
  const { at, w, h, lid, eyes } = body;
  return at.map(([x, y]) => {
    if (mood === "done") return <path key={x} d={`M${x - lid} ${y + 1}q${lid} ${lid + 0.5} ${2 * lid} 0`} />;
    if (mood === "quiet" || mood === "stuck") return <rect key={x} x={x - w * 1.1} y={y - 1} width={w * 2.2} height={h * 0.97} rx={w * 0.94} />;
    return (
      <g key={x}>
        <rect x={x - w} y={y - h} width={w * 2} height={h * 2} rx={w} />
        {eyes === "dark" && <circle cx={x - w * 0.22} cy={y - h * 0.55} r={w * 0.4} />}
      </g>
    );
  });
}

type FaceProps = { who: Who; mood: Mood; size: number; id: string; isLow?: boolean; look?: FaceLook };

export function Face({ who, mood, size, id, isLow = false, look: only }: FaceProps) {
  const el = useRef<HTMLSpanElement>(null);
  const me = useMe();
  const look = only ?? me.look;
  const body = bodyOf(look, who, mood, isLow);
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
    <span ref={el} className={["face", look, who, mood, body.eyes, !body.isFirst && "own"].filter(Boolean).join(" ")} style={style} aria-hidden="true">
      <span className="bob">
        <img className="body" src={body.src} alt="" draggable={false} />
        <svg viewBox="0 0 64 64" className="eyes">
          <Eyes body={body} mood={mood} />
        </svg>
      </span>
      {(mood === "ask" || mood === "stuck") && <i>!</i>}
    </span>
  );
}
