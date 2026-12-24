import type { StepCount } from "../../lib/note-shape.ts";

const AROUND = 2 * Math.PI * 18;
const TEXT_MAX = 4;

export function Ring({ done, all }: StepCount) {
  const count = `${done}/${all}`;
  const said = count.length > TEXT_MAX ? `${Math.floor((done / all) * 100)}%` : count;
  return (
    <svg className="nr-ring" viewBox="0 0 42 42" role="img" aria-label={`${done} of ${all} steps done`}>
      <circle cx="21" cy="21" r="18" />
      {done > 0 && <circle className="arc" cx="21" cy="21" r="18" transform="rotate(-90 21 21)" strokeDasharray={`${(AROUND * done) / all} ${AROUND}`} />}
      <text x="21" y="21" dominantBaseline="central">
        {said}
      </text>
    </svg>
  );
}
