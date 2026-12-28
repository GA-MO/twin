import type { CSSProperties, ReactNode } from "react";
import type { Body, Gaze, Mood, Who } from "../../lib/looks.ts";

function BigEye({ x, y, w, h }: Record<"x" | "y" | "w" | "h", number>) {
  return (
    <g>
      <ellipse className="rim" cx={x} cy={y} rx={w} ry={h} />
      <ellipse className="iris" cx={x} cy={y + h * 0.04} rx={w * 0.9} ry={h * 0.9} />
      <ellipse className="glow" cx={x} cy={y + h * 0.3} rx={w * 0.72} ry={h * 0.6} />
      <g className="pupil">
        <ellipse cx={x} cy={y} rx={w * 0.66} ry={h * 0.72} />
        <circle cx={x - w * 0.26} cy={y - h * 0.34} r={w * 0.27} />
        <circle cx={x + w * 0.28} cy={y + h * 0.32} r={w * 0.13} />
      </g>
    </g>
  );
}

function Eyes({ body, mood }: { body: Body; mood: Mood }) {
  const { at, w, h, lid, eyes } = body;
  const half = eyes === "big" ? { w: w / 2, h: h / 2 } : { w, h };
  return at.map(([x, y]) => {
    if (mood === "done") return <path key={x} d={`M${x - lid} ${y + 1}q${lid} ${lid + 0.5} ${2 * lid} 0`} />;
    if (mood === "quiet" || mood === "stuck") return <rect key={x} x={x - half.w * 1.1} y={y - 1} width={half.w * 2.2} height={half.h * 0.97} rx={half.w * 0.94} />;
    if (eyes === "big") return <BigEye key={x} x={x} y={y} w={w} h={h} />;
    return (
      <g key={x}>
        <rect x={x - w} y={y - h} width={w * 2} height={h * 2} rx={w} />
        {eyes === "dark" && <circle cx={x - w * 0.22} cy={y - h * 0.55} r={w * 0.4} />}
      </g>
    );
  });
}

export type Vars = CSSProperties & Record<`--${string}`, string>;

const GAZE = { x: "--gaze-x", y: "--gaze-y", dx: "--dx", dy: "--dy", lift: "--lift" } as const satisfies Record<keyof Gaze, `--${string}`>;
const GAZES = ["x", "y", "dx", "dy", "lift"] as const;

const percent = (n: number) => `${Math.round((n / 64) * 10_000) / 100}`;

export function faceVars({ gaze, colors, turn }: Body): Vars {
  const vars: Vars = turn ? { "--floor": `${percent(turn.shape.floor)}%`, "--rise": percent(turn.shape.rise) } : {};
  for (const key of GAZES) if (gaze?.[key] !== undefined) vars[GAZE[key]] = `${gaze[key]}%`;
  if (colors?.lit) vars["--eye-lit"] = colors.lit;
  if (colors?.halo) vars["--eye-halo"] = colors.halo;
  return vars;
}

export const faceClass = (who: Who, mood: Mood, body: Body) => ["face", who, mood, body.eyes, !body.isFirst && "own"].filter(Boolean).join(" ");

export function FaceInside({ body, mood, children }: { body: Body; mood: Mood; children?: ReactNode }) {
  return (
    <>
      <span className="bob">
        <img className="body" src={body.src} alt="" draggable={false} />
        <svg viewBox="0 0 64 64" className="eyes">
          <Eyes body={body} mood={mood} />
        </svg>
        {children}
      </span>
      {(mood === "ask" || mood === "stuck") && <i>!</i>}
    </>
  );
}
