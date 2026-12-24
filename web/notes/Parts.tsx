import { useState } from "react";
import type { NoteStep, StoryLine } from "../../lib/note-shape.ts";
import type { NoteParts, NoteRow } from "../../lib/web/types.ts";
import { dayName, localDay, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { stateOf, waitOf } from "./list.ts";

const LINE_MAX = 5;
const NAME_MAX = 90;
const BARS_MAX = 24;
const STEPS_SHOWN = 12;
const STORY_SHOWN = 8;

const lengthOf = (html: string) => html.replace(/<[^>]*>/g, "").length;

const Html = ({ as: As = "span", html }: { as?: "span" | "b" | "em"; html: string }) => <As dangerouslySetInnerHTML={{ __html: html }} />;

function More({ count, shown, onAll }: { count: number; shown: number; onAll(): void }) {
  if (count <= shown) return null;
  return (
    <button className="btn plain" onClick={onAll}>
      Show all {count}
    </button>
  );
}

function Trail({ steps }: { steps: NoteStep[] }) {
  return (
    <ol className="trail" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={i} className={s.state}>
          <i role="img" aria-label={s.state === "done" ? "Done" : "Not done"} />
          <div>
            <Html as="b" html={s.name} />
            <Html as="em" html={s.detail} />
          </div>
        </li>
      ))}
    </ol>
  );
}

const STATE = { done: "Done", open: "Not done", cut: "Cut" } as const;

function Tally({ steps }: { steps: NoteStep[] }) {
  const [isAll, setAll] = useState(false);
  const kept = steps.filter((s) => s.state !== "cut");
  const done = kept.filter((s) => s.state === "done").length;
  const cut = steps.length - kept.length;
  const from = Math.max(0, Math.min(steps.findIndex((s) => s.state === "open") - 1, steps.length - STEPS_SHOWN));
  return (
    <section className="tally" aria-label="Steps">
      <h2>
        {done} of {kept.length} done{cut > 0 && <span>{cut} cut</span>}
      </h2>
      <div className="bars" aria-hidden>
        {kept.length <= BARS_MAX ? kept.map((_, i) => <i key={i} className={i < done ? "done" : ""} />) : <i className="part" style={{ backgroundSize: `${(done / kept.length) * 100}% 100%` }} />}
      </div>
      <ol>
        {(isAll ? steps : steps.slice(from, from + STEPS_SHOWN)).map((s, i) => (
          <li key={i} className={s.state}>
            <i role="img" aria-label={STATE[s.state]} />
            <Html html={s.name} />
            <Html as="em" html={s.detail} />
          </li>
        ))}
      </ol>
      {!isAll && <More count={steps.length} shown={STEPS_SHOWN} onAll={() => setAll(true)} />}
    </section>
  );
}

function Story({ story, now }: { story: StoryLine[]; now: number }) {
  const [isAll, setAll] = useState(false);
  return (
    <section className="story" aria-label="What happened">
      <ol>
        {(isAll ? story : story.slice(0, STORY_SHOWN)).map((e, i) => (
          <li key={i}>
            <time dateTime={e.date}>{dayName(localDay(e.date), now)}</time>
            <div>
              <Html as="b" html={e.what} />
              <span>
                <Html html={e.by} /> <code>{e.commits.join(", ")}</code>
              </span>
            </div>
          </li>
        ))}
      </ol>
      {!isAll && <More count={story.length} shown={STORY_SHOWN} onAll={() => setAll(true)} />}
    </section>
  );
}

export function Parts({ note, parts: { lead, next, steps, story }, now }: { note: NoteRow; parts: NoteParts; now: number }) {
  const { folder, canAct } = useMe();
  const wait = waitOf(note, now);
  const isLine = steps.length <= LINE_MAX && steps.every((s) => s.state !== "cut" && lengthOf(s.name) + lengthOf(s.detail) <= NAME_MAX);
  return (
    <>
      {(wait || lead) && (
        <p className="gist">
          {wait && (
            <em>
              Waiting for {wait.who}
              {wait.days > 0 && `, ${plural(wait.days, "day")}`}.
            </em>
          )}{" "}
          <Html html={lead} />
        </p>
      )}
      {next && canAct && stateOf(note) !== "closed" && (
        <a className="btn onward" href={claudeLink(folder, `Work on notes/${note.file}: ${next}`)} title="Opens in Claude">
          {next}
        </a>
      )}
      {steps.length > 0 && (isLine ? <Trail steps={steps} /> : <Tally steps={steps} />)}
      {story.length > 0 && <Story story={story} now={now} />}
    </>
  );
}
