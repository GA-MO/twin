import { useEffect, useRef } from "react";
import type { Mood, Who } from "../../lib/looks.ts";
import { useCharacter } from "../me.ts";
import { faceClass, FaceInside, faceVars, type Vars } from "./FaceInside.tsx";
import { followMouse, useStillness } from "./gaze.ts";
import { Stars } from "./Stars.tsx";
import { hopWhenPressed, turnFace } from "./turning.ts";

export type { Mood, Who } from "../../lib/looks.ts";

const AWAKE: Mood[] = ["look", "work", "ask", "stuck", "listen"];
const STARS_FROM = 34;
const BREATHES_FROM = 34;

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.target instanceof HTMLElement) e.target.dataset["away"] = e.isIntersecting ? "" : "yes";
});

const offsetOf = (id: string) => [...id].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 4300, 7) / 1000;

type FaceProps = { who: Who; mood: Mood; size: number; id: string; isLow?: boolean; look?: string; motion?: "full" | "calm" | "still" };

export function Face({ who, mood, size, id, isLow = false, look: only, motion = "full" }: FaceProps) {
  const el = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const body = useCharacter(only).body(who, mood, isLow);
  const isStill = useStillness();
  const canMove = motion !== "still" && !isStill;
  const turn = canMove ? body.turn : null;
  const isCalm = motion === "calm";
  const isFlat = isCalm || (size < BREATHES_FROM && (mood === "done" || mood === "quiet"));
  const at = offsetOf(id);
  useEffect(() => {
    const face = el.current;
    if (!face) return;
    if (!turn) delete face.dataset["turns"];
    seen.observe(face);
    const bob = canvas.current?.parentElement;
    const ends =
      turn && canvas.current && bob
        ? [turnFace(face, bob, canvas.current, { body: { ...body, turn }, mood, at, isCalm, isLow })]
        : [AWAKE.includes(mood) && followMouse(face), canMove && hopWhenPressed(face, mood)];
    return () => {
      seen.unobserve(face);
      for (const end of ends) if (end) end();
    };
  }, [turn?.src, canMove, mood, at, isCalm, isLow]);
  const style: Vars = { "--s": `${size}px`, "--at": `-${at}s`, ...faceVars(body) };
  return (
    <span ref={el} className={[faceClass(who, mood, body), turn && "turns", motion === "still" && "still", isFlat && "calm"].filter(Boolean).join(" ")} style={style} aria-hidden="true">
      <FaceInside body={body} mood={mood}>
        {turn && <canvas ref={canvas} className="turning-body" />}
      </FaceInside>
      {turn && mood === "stuck" && size >= STARS_FROM && <Stars />}
    </span>
  );
}
