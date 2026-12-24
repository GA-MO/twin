import type { Lesson } from "../../lib/lessons.ts";
import type { Fix, GrowthData } from "../../lib/web/types.ts";
import { plural } from "../format.ts";
import { Face } from "../live/Face.tsx";
import { useMe } from "../me.ts";
import { type Kind, KINDS_DONE, standing, total } from "./words.ts";

export type SideProps = { data: GrowthData; toCheck: number; onLesson(id: string): void; onTeach(): void; onDid(kind: Kind): void };

type ToDo = { title: string; more: string; button: string; go(): void };

const DONE: Record<(typeof KINDS_DONE)[number], string> = { answer: "answered", approve: "approved", close: "closed", dispatch: "sent out" };

function worst(fixes: Fix[], lessons: Lesson[]): Lesson | null {
  return lessons.find((l) => l.id === fixes[0]?.lesson) ?? null;
}

function toDos({ data, toCheck, onLesson, onTeach, onDid }: SideProps, name: string): ToDo[] {
  const first = worst(data.fixes, data.lessons);
  const [one, two, ...others] = data.teach.map((t) => t.title);
  return [
    ...(first ? [{ title: first.mistake, more: `${standing(first)}. A fix is ready`, button: "Fix", go: () => onLesson(first.id) }] : []),
    ...(data.teach.length ? [{ title: `Teach ${plural(data.teach.length, "thing")} you said`, more: [[one, two].filter(Boolean).join(", "), others.length > 0 && `and ${others.length} more`].filter(Boolean).join(" "), button: "Teach", go: onTeach }] : []),
    ...(toCheck ? [{ title: `Check ${plural(toCheck, "answer")}`, more: `${name} answered these for you`, button: "Check", go: () => onDid("check") }] : []),
  ];
}

export function Start(props: SideProps) {
  const { name } = useMe();
  const items = toDos(props, name);
  return (
    <section className="tile g-start">
      <header>
        <Face who="twin" mood="look" size={48} id="start" />
        <div>
          <h2>Make {name} more like you</h2>
          <p>{items.length > 1 ? `${items.length} things to do, best first` : items.length ? "1 thing to do" : "Nothing to do right now"}</p>
        </div>
      </header>
      <ol>
        {items.map((item, i) => (
          <li key={item.button}>
            <i>{i + 1}</i>
            <div>
              <b>{item.title}</b>
              <p>{item.more}</p>
            </div>
            <button data-do={item.button} className={`btn ${i ? "" : "main"}`} onClick={item.go}>
              {item.button}
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function WeekTile({ data, onDid }: Pick<SideProps, "data" | "onDid">) {
  const { did, changed, again } = data;
  const all = total(did);
  const count = new Map(did.map((d) => [d.action, d.count]));
  return (
    <section className="tile g-week">
      <h2>This week</h2>
      <div className="g-big">
        <button disabled={!all} onClick={() => onDid("all")}>
          <b>{all}</b>
          <span>
            decided for you, you changed {changed || "none"}
          </span>
        </button>
        <div>
          <b>{again.week}</b>
          <span>
            {again.week === 1 ? "time" : "times"} you had to say it again, {again.before || "none"} the week before
          </span>
        </div>
      </div>
      {all > 0 && (
        <div className="g-split">
          {KINDS_DONE.map((k) => {
            const n = count.get(k) ?? 0;
            return (
              <button key={k} disabled={!n} onClick={() => onDid(k)}>
                <b>{n}</b> {DONE[k]}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
