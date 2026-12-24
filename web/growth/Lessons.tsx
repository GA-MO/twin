import type { Lesson } from "../../lib/lessons.ts";
import { byTimes, FULL_DAYS, standing, titleOf } from "./words.ts";

const ROUND = 2 * Math.PI * 16;

export function Badge({ days }: { days: number }) {
  return (
    <svg viewBox="0 0 36 36" className="g-badge" aria-hidden="true">
      <circle cx="18" cy="18" r="16" />
      <circle className="arc" cx="18" cy="18" r="16" strokeDasharray={`${(Math.min(days, FULL_DAYS) / FULL_DAYS) * ROUND} ${ROUND}`} />
      <text x="18" y="22.5">
        {days}
      </text>
    </svg>
  );
}

function Line({ lesson, isOn, onOpen }: { lesson: Lesson; isOn: boolean; onOpen(): void }) {
  return (
    <li>
      <button className={`g-lesson ${lesson.isLearned ? "" : "late"}`} aria-current={isOn ? "true" : undefined} data-lesson={lesson.id} onClick={onOpen}>
        <span className="g-mark">{lesson.isLearned ? <i /> : <Badge days={lesson.days} />}</span>
        <b>{titleOf(lesson)}</b>
        <em>{standing(lesson)}</em>
      </button>
    </li>
  );
}

export function LessonList({ lessons, opened, onOpen }: { lessons: Lesson[]; opened: string | null; onOpen(id: string): void }) {
  const late = byTimes(lessons.filter((l) => !l.isLearned));
  const learned = lessons.filter((l) => l.isLearned);
  const part = (title: string, rows: Lesson[]) =>
    rows.length > 0 && (
      <section>
        <h2>
          <b>{rows.length}</b> {title}
        </h2>
        <ul>
          {rows.map((l) => (
            <Line key={l.id} lesson={l} isOn={l.id === opened} onOpen={() => onOpen(l.id)} />
          ))}
        </ul>
      </section>
    );
  return (
    <>
      {part("still happening", late)}
      {part("learned", learned)}
    </>
  );
}
