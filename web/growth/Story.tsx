import type { CSSProperties } from "react";
import type { Lesson, LessonEvent } from "../../lib/lessons.ts";
import type { Fix, Teach } from "../../lib/web/types.ts";
import { dayName, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { daysOf, draftPrompt, FULL_DAYS, improvePrompt, teachPrompt, titleOf } from "./words.ts";

export type Vars = CSSProperties & Record<`--${string}`, string | number>;

const row = (i: number): Vars => ({ "--row": i });

function Days({ days }: { days: number }) {
  return (
    <div className="g-days">
      {Array.from({ length: FULL_DAYS }, (_, i) => {
        const style: Vars = { "--i": i };
        return <i key={i} className={i < days ? "y" : ""} style={style} />;
      })}
    </div>
  );
}

function Happened({ event, at, now }: { event: LessonEvent; at: number; now: number }) {
  const { name } = useMe();
  const isChange = event.kind === "changed";
  return (
    <li className={`g-line g-event ${isChange ? "did" : ""}`} style={row(at)}>
      <time>{[dayName(event.at, now), isChange ? `${name} changed` : event.project].filter(Boolean).join(", ")}</time>
      {event.text ? <p>{event.text}</p> : <p className="g-quiet">You said it here</p>}
    </li>
  );
}

function Next({ lesson, fix, at, isBusy, onSkip }: { lesson: Lesson; fix: Fix | undefined; at: number; isBusy: boolean; onSkip(fix: Fix): void }) {
  const { name, folder, canAct } = useMe();
  if (!fix)
    return (
      <section className="g-line g-next" style={row(at)}>
        <h3>No fix yet</h3>
        <p>{name} writes one for you to read first.</p>
        <a className="btn" href={claudeLink(folder, draftPrompt(lesson))}>
          Draft a fix
        </a>
      </section>
    );
  return (
    <section className="g-line g-next" style={row(at)}>
      <h3>What would change next</h3>
      <p>{fix.change}</p>
      <a className="btn main" href={claudeLink(folder, improvePrompt(fix.title))}>
        Fix this
      </a>
      {fix.check && <p className="g-check">You will know it worked when: {fix.check}</p>}
      <button className="link" disabled={!canAct || isBusy} onClick={() => onSkip(fix)}>
        Not this one
      </button>
    </section>
  );
}

export type StoryProps = { lesson: Lesson; fixes: Fix[]; now: number; isBusy: boolean; onSkip(fix: Fix): void };

export function StoryCard({ lesson, fixes, now, isBusy, onSkip, most = Number.POSITIVE_INFINITY }: StoryProps & { most?: number }) {
  const { isLearned, days, events } = lesson;
  const shown = events.slice(-most);
  const older = events.length - shown.length;
  const fix = fixes.find((f) => f.lesson === lesson.id) ?? fixes.find((f) => f.keys[0] === lesson.fix?.[0]);
  return (
    <article className={`g-card ${isLearned ? "ok" : ""}`}>
      <header className="g-line" style={row(0)}>
        <h2>{titleOf(lesson)}</h2>
        <Days days={days} />
        <p>{isLearned ? `Learned. Not said again for ${plural(days, "day")}` : `${daysOf(lesson)} without saying it again`}</p>
      </header>
      <ol>
        {older > 0 && (
          <li className="g-line g-event g-quiet" style={row(1)}>
            {plural(older, "earlier time")}
          </li>
        )}
        {shown.map((e, i) => (
          <Happened key={`${e.at} ${e.kind} ${i}`} event={e} at={i + 1} now={now} />
        ))}
      </ol>
      {!isLearned && <Next lesson={lesson} fix={fix} at={shown.length + 1} isBusy={isBusy} onSkip={onSkip} />}
    </article>
  );
}

export function TeachCard({ teach }: { teach: Teach[] }) {
  const { name, folder } = useMe();
  return (
    <article className="g-card">
      <header className="g-line" style={row(0)}>
        <h2>{plural(teach.length, "thing")} you said, not learned yet</h2>
        <p>Teach one, and {name} writes it into how it works.</p>
      </header>
      <ul>
        {teach.map((t, i) => (
          <li key={t.file} className="g-line g-ask" style={row(i + 1)}>
            <div>
              <b>{t.title}</b>
              {t.words !== t.title && <p>{t.words}</p>}
            </div>
            <a className="btn" href={claudeLink(folder, teachPrompt(t.file))}>
              Teach
            </a>
          </li>
        ))}
      </ul>
    </article>
  );
}
