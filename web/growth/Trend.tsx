import { type ReactNode, useId } from "react";
import type { GrowthData } from "../../lib/web/types.ts";
import { dayName, localDay, plural } from "../format.ts";
import { useMe } from "../me.ts";
import { curve, placeOf, pointsOf, resultOf, verdictOf } from "./words.ts";

const at = ({ x, y }: { x: number; y: number }) => ({ left: `${x}%`, top: `${y}%` });
const side = (x: number) => (x < 22 ? "to-right" : x > 78 ? "to-left" : "");

function Mark({ x, y, kind, label, children }: { x: number; y: number; kind: string; label: string; children: ReactNode }) {
  return (
    <button className={`mark ${kind} ${side(x)}`} style={at({ x, y })} aria-label={label}>
      {kind === "tri" && (
        <svg viewBox="0 0 22 20" aria-hidden="true">
          <path d="M11 3 19 17H3Z" />
        </svg>
      )}
      <span className="about">{children}</span>
    </button>
  );
}

export function Trend({ data, now }: { data: GrowthData; now: number }) {
  const { name } = useMe();
  const id = useId();
  const points = pointsOf(data.weeks);
  const last = points.at(-1);
  if (!last) return null;
  const isNow = last.week === data.weeks.at(-1);
  const line = curve(points);
  const rounds = data.rounds.flatMap((r) => {
    const place = placeOf(r.date, points);
    return place ? [{ r, place }] : [];
  });
  const isCovered = (x: number) => rounds.some(({ place }) => Math.abs(place.x - x) < 1);
  const first = data.weeks.length - Math.max(1, data.weeks.slice(data.weeks.findIndex((w) => w.runs)).length);
  const days = data.weeks.slice(first);
  return (
    <section className={`trend ${isNow && data.word === "worse" ? "down" : ""}`} aria-label="Jobs that needed nothing more from you, by week">
      {rounds.length > 0 && (
        <p className="key">
          <svg viewBox="0 0 22 20" aria-hidden="true">
            <path d="M11 3 19 17H3Z" />
          </svg>
          When you improved {name}
        </p>
      )}
      <div className="plot">
        {[true, false].map((isGlow) => (
          <svg key={String(isGlow)} className={isGlow ? "glow" : "line"} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={`${id}line${isGlow}`} gradientUnits="userSpaceOnUse" x1={0} x2={100} y1={0} y2={0}>
                <stop stopColor="#2d608c" />
                <stop offset={0.7} stopColor="#4fb3ff" />
                <stop offset={0.87} stopColor="#8fd0ff" />
                <stop offset={1} className="end" />
              </linearGradient>
              <linearGradient id={`${id}fill`} x1={0} x2={0} y1={0} y2={1}>
                <stop stopColor="#4fb3ff" stopOpacity={0.26} />
                <stop offset={1} stopColor="#4fb3ff" stopOpacity={0} />
              </linearGradient>
            </defs>
            {!isGlow && points.length > 1 && <path d={`${line}V100H${points[0]!.x}Z`} fill={`url(#${id}fill)`} />}
            {points.length > 1 && <path d={line} className="stroke" stroke={`url(#${id}line${isGlow})`} />}
          </svg>
        ))}
        {points.map((p) => (
          <Mark key={p.week.to} {...p} kind={p === last ? "dot" : isCovered(p.x) ? "week covered" : "week"} label={`${dayName(localDay(p.week.to), now)}: ${p.percent}%, ${p.week.right} of ${plural(p.week.runs, "job")}`}>
            <b>
              {p.week.right} of {plural(p.week.runs, "job")}
            </b>
            <span>
              {p.week.wrong} wrong, {p.week.more} you asked more of
            </span>
          </Mark>
        ))}
        {points.map((p) => (
          <span key={p.week.to} className={p === last ? "now" : "percent"} style={at(p)} aria-hidden="true">
            {p.percent}%
          </span>
        ))}
        {rounds.map(({ r, place }) => (
          <Mark key={r.date} {...place} kind="tri" label={`Improved ${dayName(localDay(r.date), now)}: ${r.what[0] ?? ""}. ${resultOf(r)}`}>
            <b>{r.what[0]}</b>
            <span>
              {dayName(localDay(r.date), now)}. {resultOf(r)}
            </span>
            {verdictOf(r) && <span>{verdictOf(r)}</span>}
          </Mark>
        ))}
        {days.map((w, i) => (
          <time key={w.to} className={(days.length - 1 - i) % 2 ? "odd" : ""} style={{ left: `${days.length < 2 ? 100 : (100 * i) / (days.length - 1)}%` }}>
            {i === days.length - 1 ? "This week" : dayName(localDay(w.to), now)}
          </time>
        ))}
      </div>
    </section>
  );
}

export function Spark({ data }: { data: GrowthData }) {
  const points = pointsOf(data.weeks);
  const last = points.at(-1);
  if (!last || points.length < 2) return null;
  return (
    <span className="spark" aria-hidden="true">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={curve(points)} />
      </svg>
      <i style={at(last)} />
    </span>
  );
}
