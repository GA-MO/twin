import { useLayoutEffect, useRef } from "react";
import type { Job, Steps, Sub } from "../../lib/web/types.ts";
import type { Sent } from "../feed.ts";
import { duration, plural, sinceOf } from "../format.ts";
import type { Tab } from "../ui/JobSheet.tsx";
import { answeredWords } from "../ui/Answers.tsx";
import { QuickAnswers, Said } from "../ui/Need.tsx";
import { useMe } from "../me.ts";
import { Face } from "./Face.tsx";
import { crewOf, isAsleep, isOver, isWaiting, moodOf } from "./scene.ts";

const doing = (s: Sub) => s.now || (s.role === s.title ? "Just started" : s.title);
const waited = (ms: number) => (ms < 60_000 ? "Just now" : `Waiting ${duration(ms)}`);

function timeOf(job: Job, now: number): string {
  if (isOver(job)) return "Finished";
  if (job.state === "paused") return "Paused";
  if (isWaiting(job) && job.finishedAt !== null) return waited(now - job.finishedAt);
  if (job.isQuiet) return `Quiet ${duration(now - job.activeAt)}`;
  return now - job.startedAt < 60_000 ? "Just now" : duration(now - job.startedAt);
}

function nowText(job: Job): string {
  if (job.need?.kind === "question" && job.need.list.length) return job.need.list[0]!;
  return job.need?.text || job.now;
}

const MOST_SEGMENTS = 24;

function StepBar({ title, done, of }: Steps) {
  const at = title === null ? done : done + 1;
  return (
    <div className="stepbar" role="img" aria-label={`Step ${at} of ${of}`}>
      {of <= MOST_SEGMENTS && Array.from({ length: of }, (_, i) => <i key={i} className={i < done ? "past" : i < at ? "here" : ""} />)}
      <span>
        {at} of {of}
      </span>
    </div>
  );
}

function Doing({ job, now }: { job: Job; now: number }) {
  const said = job.steps?.title ?? job.now;
  return (
    <>
      {(said || !job.last) && <p key={said}>{said || "Starting"}</p>}
      {job.steps && <StepBar {...job.steps} />}
      {job.last && (
        <div className="lately">
          <span>{job.last.text}</span>
          <time>{sinceOf(job.last.at, now)}</time>
        </div>
      )}
    </>
  );
}

export const SubCard = ({ sub }: { sub: Sub }) => (
  <div className={`sub ${sub.isRunning ? "on" : ""}`} data-sub>
    <Face who="agent" mood={sub.isRunning ? "work" : "done"} size={30} id={sub.id} />
    <div>
      <b>{sub.title}</b>
      <span>{sub.isRunning ? sub.now || "Just started" : `${plural(sub.calls, "tool call")}, ${duration(sub.activeAt - sub.startedAt)}`}</span>
    </div>
  </div>
);

function Crew({ job }: { job: Job }) {
  const { working, moreWorking, done } = crewOf(job);
  return (
    <div className={`crew ${working.length ? "on" : ""}`}>
      <em>Sent {plural(job.subs.length, "agent")}</em>
      {working.map((s) => (
        <div key={s.id} className="mate">
          <Face who="agent" mood="work" size={38} id={s.id} />
          <div>
            <b>{s.role}</b>
            <span>{doing(s)}</span>
          </div>
        </div>
      ))}
      {[
        { of: moreWorking, mood: "listen" as const, text: "more working" },
        { of: done, mood: "done" as const, text: "done" },
      ].map(
        ({ of, mood, text }) =>
          of.count > 0 && (
            <div key={text} className="heap">
              {of.faces.map((s) => (
                <Face key={s.id} who="agent" mood={mood} size={22} id={s.id} />
              ))}
              <span>
                {of.count} {text}
              </span>
            </div>
          ),
      )}
    </div>
  );
}

function Actions({ isWorking, onDetails, onClose }: { isWorking: boolean; onDetails(at?: Tab): void; onClose(): void }) {
  const el = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = el.current;
    return () => {
      if (bar?.contains(document.activeElement)) bar.closest(".card")?.querySelector<HTMLElement>("h2 button")?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <footer ref={el}>
      <button className="chip" onClick={() => onDetails("brief")}>
        Brief
      </button>
      {!isWorking && (
        <button className="chip" onClick={() => onDetails()}>
          Details
        </button>
      )}
      <button className="chip" onClick={onClose}>
        Close
      </button>
    </footer>
  );
}

export function Helped({ job, isLine = false, onOpen }: { job: Job; isLine?: boolean; onOpen(): void }) {
  const { name } = useMe();
  if (!job.answers.twin) return null;
  const words = answeredWords(name, job.answers);
  return (
    <button className={`helped ${isLine ? "line" : ""} ${job.answers.changed ? "changed" : ""}`} title={isLine ? undefined : `${words}${job.answers.changed ? `, and you changed ${job.answers.changed}` : ""}`} aria-label={`${words}. See what it said`} onClick={onOpen}>
      <Face who="twin" mood="look" size={22} id={`${job.id} answers`} />
      <span>{isLine ? words : job.answers.twin}</span>
    </button>
  );
}

export function JobCard({ job, sent, isOpened, now, isList = false, onToggle, onDetails }: { job: Job; sent: Sent | null; isOpened: boolean; now: number; isList?: boolean; onToggle(): void; onDetails(at?: Tab): void }) {
  const isAsking = isWaiting(job) && !sent;
  const hasCrew = job.subs.length > 0;
  const isBusy = job.state === "working" && !job.isQuiet && !sent;
  const text = nowText(job);
  return (
    <>
      <article className={["card", isAsking ? "ask" : "", isBusy ? "busy" : "", isAsleep(job) && !sent ? "over" : "", sent ? "held" : "", isOpened ? "opened" : ""].filter(Boolean).join(" ")}>
        <header>
          <Face who="worker" mood={moodOf(job, sent)} size={46} id={job.id} />
          <div>
            <b>Worker</b>
            <time>{timeOf(job, now)}</time>
            <span>{job.project}</span>
          </div>
        </header>
        <h2>
          <button aria-expanded={hasCrew ? isOpened : undefined} onClick={hasCrew ? onToggle : () => onDetails()}>
            <span>{job.title}</span>
          </button>
        </h2>
        {job.state === "working" && !sent ? <Doing job={job} now={now} /> : text && <p key={text}>{text}</p>}
        {isAsking && job.need && <QuickAnswers job={job} need={job.need} onOpen={() => onDetails()} />}
        {job.state === "paused" && !sent && (
          <div className="opts">
            <button className="btn" onClick={() => onDetails()}>
              Carry on
            </button>
          </div>
        )}
        {sent && <Said job={job} sent={sent} />}
        {isList && <Helped job={job} isLine onOpen={() => onDetails("answers")} />}
        {isOpened && <Actions isWorking={job.state === "working"} onDetails={onDetails} onClose={onToggle} />}
      </article>
      {hasCrew && !isOpened && <Crew job={job} />}
    </>
  );
}
