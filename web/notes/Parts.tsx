import { useState } from "react";
import { flippedStep, type NoteStep, type StoryLine } from "../../lib/note-shape.ts";
import type { Media, NoteParts, NoteRow } from "../../lib/web/types.ts";
import { dayName, localDay, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { Html } from "./Html.tsx";
import { stateOf, waitOf } from "./list.ts";
import { Options } from "./Options.tsx";
import { Prose } from "./Prose.tsx";
import { StageLine } from "./Stages.tsx";

const LINE_MAX = 5;
const NAME_MAX = 90;
const BARS_MAX = 24;
const STEPS_SHOWN = 12;
const STORY_SHOWN = 8;

const lengthOf = (html: string) => html.replace(/<[^>]*>/g, "").length;

function More({ count, shown, onAll }: { count: number; shown: number; onAll(): void }) {
  if (count <= shown) return null;
  return (
    <button className="btn plain" onClick={onAll}>
      Show all {count}
    </button>
  );
}

type StepsProps = { steps: NoteStep[]; onFlip: ((at: number) => void) | null };

const idOf = (at: number) => `step-${at}`;

function Tick({ step, at, onFlip }: { step: NoteStep; at: number; onFlip: (() => void) | null }) {
  if (!onFlip || step.state === "cut") return <i className="tick" role="img" aria-label={STATE[step.state]} />;
  return <input className="tick" type="checkbox" checked={step.state === "done"} onChange={onFlip} aria-labelledby={idOf(at)} title={step.state === "done" ? "Open again" : "Mark done"} />;
}

function Trail({ steps, onFlip }: StepsProps) {
  return (
    <ol className="trail" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={i} className={s.state}>
          <Tick step={s} at={i} onFlip={onFlip && (() => onFlip(i))} />
          <div>
            <Html as="b" id={idOf(i)} html={s.name} />
            <Html as="em" html={s.detail} />
          </div>
        </li>
      ))}
    </ol>
  );
}

const STATE = { done: "Done", open: "Not done", cut: "Cut" } as const;

function Tally({ steps, onFlip }: StepsProps) {
  const [isAll, setAll] = useState(false);
  const [from] = useState(() => Math.max(0, Math.min(steps.findIndex((s) => s.state === "open") - 1, steps.length - STEPS_SHOWN)));
  const kept = steps.filter((s) => s.state !== "cut");
  const done = kept.filter((s) => s.state === "done").length;
  const cut = steps.length - kept.length;
  return (
    <section className="tally" aria-label="Steps">
      <h2>
        {done} of {kept.length} done{cut > 0 && <span>{cut} cut</span>}
      </h2>
      <div className="bars" aria-hidden>
        {kept.length <= BARS_MAX ? kept.map((_, i) => <i key={i} className={i < done ? "done" : ""} />) : <i className="part" style={{ backgroundSize: `${(done / kept.length) * 100}% 100%` }} />}
      </div>
      <ol>
        {steps.map((s, i) =>
          isAll || (i >= from && i < from + STEPS_SHOWN) ? (
            <li key={i} className={s.state}>
              <Tick step={s} at={i} onFlip={onFlip && (() => onFlip(i))} />
              <Html id={idOf(i)} html={s.name} />
              <Html as="em" html={s.detail} />
            </li>
          ) : null,
        )}
      </ol>
      {!isAll && <More count={steps.length} shown={STEPS_SHOWN} onAll={() => setAll(true)} />}
    </section>
  );
}

function useFlips(written: NoteStep[], onFlip: (at: number, step: NoteStep) => Promise<boolean>) {
  const [ahead, setAhead] = useState({ of: written, steps: written });
  const steps = ahead.of === written ? ahead.steps : written;
  const flip = (at: number) => {
    const step = steps[at]!;
    setAhead({ of: written, steps: steps.with(at, flippedStep(step)) });
    void onFlip(at, step).then((isDone) => isDone || setAhead({ of: written, steps: written }));
  };
  return { steps, flip };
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
                <Html html={e.by} /> {e.mark && <span>{`${e.mark.kind} ${e.mark.stage}`}</span>} <code>{e.commits.join(", ")}</code>
              </span>
            </div>
          </li>
        ))}
      </ol>
      {!isAll && <More count={story.length} shown={STORY_SHOWN} onAll={() => setAll(true)} />}
    </section>
  );
}

export function Parts({ note, parts: { lead, diagram, next, options, steps: written, story }, media, now, onOpen, onFlip }: { note: NoteRow; parts: NoteParts; media: Media[]; now: number; onOpen(name: string): void; onFlip(at: number, step: NoteStep): Promise<boolean> }) {
  const { steps, flip } = useFlips(written, onFlip);
  const { folder, canAct } = useMe();
  const wait = waitOf(note, now);
  const isLine = steps.length <= LINE_MAX && steps.every((s) => s.state !== "cut" && lengthOf(s.name) + lengthOf(s.detail) <= NAME_MAX);
  const canFlip = canAct && note.status !== "done" && note.status !== "dropped" ? flip : null;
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
      {diagram && <Prose html={diagram} />}
      {options.length > 0 && <Options note={note} options={options} media={media} onOpen={onOpen} />}
      {note.stages && <StageLine stages={note.stages} now={now} />}
      {steps.length > 0 && (isLine ? <Trail steps={steps} onFlip={canFlip} /> : <Tally steps={steps} onFlip={canFlip} />)}
      {story.length > 0 && <Story story={story} now={now} />}
    </>
  );
}
