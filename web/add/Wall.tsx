import { type CSSProperties, memo } from "react";

const WIDE = 480;
const GAP = 40;
const PER_SECOND = 22;
const TALL = {
  air: 480, cases: 498, due: 226, gigs: 498, gold: 226, hours: 498, jobs: 498, log: 226, mint: 226, months: 498, needs: 498, npm: 226, paper: 226, papers: 498,
  push: 480, reef: 498, release: 480, repos: 498, security: 498, servers: 226, species: 226, standup: 226, step: 480, today: 480, trip: 226, two: 699, water: 480, work: 498,
} as const;
type Picture = keyof typeof TALL;
const COLUMNS: readonly { down: number; pictures: readonly Picture[] }[] = [
  { down: 0.25, pictures: ["needs", "standup", "two", "gold", "water", "work", "species", "cases"] },
  { down: 0, pictures: ["water", "papers", "trip", "push", "jobs", "standup", "months", "mint"] },
  { down: -0.35, pictures: ["species", "gigs", "release", "cases", "npm", "air", "work", "log"] },
  { down: 0.2, pictures: ["repos", "today", "paper", "security", "step", "due", "reef", "servers"] },
  { down: -0.15, pictures: ["gold", "hours", "water", "needs", "standup", "two", "push", "mint"] },
  { down: 0.38, pictures: ["reef", "npm", "air", "months", "release", "log", "jobs", "trip"] },
  { down: -0.3, pictures: ["two", "species", "work", "gold", "today", "papers", "servers", "step"] },
  { down: 0.1, pictures: ["security", "mint", "gigs", "due", "hours", "paper", "repos", "push"] },
  { down: -0.2, pictures: ["trip", "jobs", "release", "npm", "months", "today", "log", "reef"] },
];
const secondsOf = (pictures: readonly Picture[]) => Math.round(pictures.reduce((sum, p) => sum + TALL[p] + GAP, 0) / PER_SECOND);

export const Wall = memo(() => (
  <div className="wall" aria-hidden="true">
    <div>
      {COLUMNS.map(({ down, pictures }, i) => {
        const style: CSSProperties = { marginTop: `calc(var(--w) * ${down})`, animationDuration: `${secondsOf(pictures)}s`, animationDirection: i % 2 ? "reverse" : "normal" };
        return (
          <div key={i} style={style}>
            {[...pictures, ...pictures].map((p, at) => (
              <img key={at} src={`/add/${p}.webp`} alt="" width={WIDE} height={TALL[p]} decoding="async" draggable={false} />
            ))}
          </div>
        );
      })}
    </div>
  </div>
));
