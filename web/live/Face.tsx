import { useEffect, useRef } from "react";
import type { Mood, Who } from "../../lib/looks.ts";
import { useCharacter } from "../me.ts";
import { faceClass, FaceInside, faceVars, type Vars } from "./FaceInside.tsx";
import { followMouse } from "./gaze.ts";

export type { Mood, Who } from "../../lib/looks.ts";

const AWAKE: Mood[] = ["look", "work", "ask", "stuck", "listen"];

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.target instanceof HTMLElement) e.target.dataset["away"] = e.isIntersecting ? "" : "yes";
});

const offsetOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4300, 7) / 1000;

type FaceProps = { who: Who; mood: Mood; size: number; id: string; isLow?: boolean; look?: string };

export function Face({ who, mood, size, id, isLow = false, look: only }: FaceProps) {
  const el = useRef<HTMLSpanElement>(null);
  const body = useCharacter(only).body(who, mood, isLow);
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
  const style: Vars = { "--s": `${size}px`, "--at": `-${offsetOf(id)}s`, ...faceVars(body) };
  return (
    <span ref={el} className={faceClass(who, mood, body)} style={style} aria-hidden="true">
      <FaceInside body={body} mood={mood} />
    </span>
  );
}
