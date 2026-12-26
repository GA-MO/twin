import { useEffect, useRef, useState } from "react";
import { stepLabel } from "../../mods/twin/hooks/lanes.ts";
import type { Job, NextStep, ProjectCard, ProjectRow, ProjectsData, RepoRow } from "../../lib/web/types.ts";
import { type Sent, useFeed, useNow, useSent } from "../feed.ts";
import { dayName, isOnItsWay, plural } from "../format.ts";
import { Face } from "../live/Face.tsx";
import { moodOf } from "../live/scene.ts";
import { useMe } from "../me.ts";
import { OwnButtons } from "../my/OwnButtons.tsx";
import { useGo } from "../route.ts";
import { JobSheet, jobStatus } from "../ui/JobSheet.tsx";
import { openLabel, Said } from "../ui/Need.tsx";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";

const DAY = 86_400_000;
const isWaiting = (j: Job) => j.state === "asking" || j.state === "stuck";

export function heading(cards: ProjectCard[], repos: number | null, sentOf: (job: Job) => Sent | null): { title: string; more: string } {
  const working = cards.filter((c) => c.job.state === "working" || isOnItsWay(sentOf(c.job))).length;
  const paused = cards.filter((c) => c.job.state === "paused" && !isOnItsWay(sentOf(c.job))).length;
  const waiting = cards.length - working - paused;
  const all = repos === null ? "" : `${plural(repos, "project")} in all.`;
  if (waiting) return { title: `${plural(waiting, "project")} ${waiting === 1 ? "is" : "are"} waiting for you.`, more: [working ? `${working} ${working === 1 ? "is" : "are"} working.` : "", all].filter(Boolean).join(" ") };
  if (working) return { title: `${plural(working, "project")} ${working === 1 ? "is" : "are"} working.`, more: ["No project is waiting for you.", all].filter(Boolean).join(" ") };
  return { title: "No project is waiting for you.", more: all };
}

function actionOf({ job, plan }: ProjectCard): string {
  if (job.state === "working") return "See it live";
  if (job.state === "paused") return "Carry on";
  if (job.need) return openLabel(job.need);
  if (plan) return "Read the plan";
  return job.state === "ship" && job.landing.next ? stepLabel(job.landing.next) : "Read the report";
}

function Card({ card, sent, now, onOpen }: { card: ProjectCard; sent: Sent | null; now: number; onOpen(): void }) {
  const { job } = card;
  const isAsking = isWaiting(job) && !sent;
  return (
    <article className={`pc ${isAsking ? "ask" : job.state === "working" ? "live" : ""}`}>
      <header>
        <Face who="worker" mood={moodOf(job, sent)} size={38} id={job.id} />
        <h2>{card.project}</h2>
      </header>
      <p>{job.title}</p>
      <small>
        {jobStatus(job, now)}
        {card.more > 0 && `, ${plural(card.more, "more job")}`}
      </small>
      {sent ? (
        <Said job={job} sent={sent} />
      ) : (
        <button className={`btn ${isAsking ? "main" : ""}`} onClick={onOpen}>
          {actionOf(card)}
        </button>
      )}
    </article>
  );
}

const radius = (n: number) => Math.min(13, 1.8 + Math.sqrt(n) * 2.3);

function Days({ row, from, now }: { row: ProjectRow; from: number; now: number }) {
  const total = row.days.reduce((a, b) => a + b, 0);
  return (
    <div className="days" role="img" aria-label={`${plural(total, "job")} in the last ${row.days.length} days`}>
      {row.days.map((n, i) =>
        n ? (
          <i key={i} style={{ left: `${(i / (row.days.length - 1)) * 100}%`, width: radius(n) * 2, height: radius(n) * 2 }}>
            <span className={i < 4 ? "tip first" : i > row.days.length - 5 ? "tip last" : "tip"}>
              {plural(n, "job")}, {dayName(from + i * DAY + DAY / 2, now)}
            </span>
          </i>
        ) : null,
      )}
    </div>
  );
}

const tagOf = (next: NextStep) => (next.tag === "Late" ? `${plural(next.days ?? 0, "day")} late` : next.tag);

function Next({ next }: { next: NextStep | null }) {
  const go = useGo();
  if (!next) return <span className="next none">Nothing written down</span>;
  const text = (
    <>
      <span>{next.text}</span>
      <em className={next.tag === "Late" ? "late" : ""}>{tagOf(next)}</em>
    </>
  );
  const note = next.note;
  if (!note) return <span className="next">{text}</span>;
  return (
    <a
      className="next"
      href={`/notes?note=${encodeURIComponent(note)}`}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        go("notes", { note });
      }}
    >
      {text}
    </a>
  );
}

function useShown(asked: string | null) {
  const root = useRef<HTMLLIElement>(null);
  useEffect(() => root.current?.scrollIntoView({ block: "center" }), [asked]);
  return (project: string) => (project === asked ? { ref: root, "aria-current": true } : {});
}

function Rows({ data, now, asked }: { data: ProjectsData; now: number; asked: string | null }) {
  const shown = useShown(asked);
  return (
    <section className="month">
      <header>
        <h2>Last 30 days</h2>
        <p>
          <span>{dayName(data.from, now)}</span>
          <span>Today</span>
        </p>
        <h3>Up next</h3>
      </header>
      <ul>
        {data.rows.map((r) => (
          <li key={r.project} {...shown(r.project)}>
            <b>{r.project}</b>
            <Days row={r} from={data.from} now={now} />
            <Next next={r.next} />
            <OwnButtons at={{ on: "project", project: r.project }} isSmall />
          </li>
        ))}
      </ul>
    </section>
  );
}

const lastWork = (days: number | null) => (days === null ? "No commits yet" : days === 0 ? "Last commit today" : days === 1 ? "Last commit yesterday" : `Last commit ${days} days ago`);

function All({ repos, isShown, asked }: { repos: RepoRow[]; isShown(project: string): boolean; asked: string | null }) {
  const shown = useShown(asked);
  return (
    <ul className="repos">
      {repos.map((r) => (
        <li key={r.project} {...shown(r.project)}>
          <b>{r.project}</b>
          <span>{[r.hasSession && "Chat open", r.dirty > 0 && `${plural(r.dirty, "file")} not committed`, r.ahead > 0 && `${plural(r.ahead, "commit")} not pushed`].filter(Boolean).join(", ")}</span>
          <em>{lastWork(r.lastCommitDays)}</em>
          {!isShown(r.project) && <OwnButtons at={{ on: "project", project: r.project }} isSmall />}
        </li>
      ))}
    </ul>
  );
}

function Loading() {
  return (
    <main className="page" aria-label="Loading">
      <div className="top bones">
        <Bone w={330} h={26} />
        <Bone w={230} />
      </div>
      <div className="cards">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="bone" style={{ height: 188, borderRadius: 16 }} />
        ))}
      </div>
    </main>
  );
}

export function ProjectsPage({ asked }: { asked: string | null }) {
  const feed = useFeed("projects");
  const { name } = useMe();
  const now = useNow();
  const go = useGo();
  const sentOf = useSent();
  const [opened, setOpened] = useState<string | null>(null);
  const [showsAll, setShowsAll] = useState(asked !== null);
  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;

  const { cards, rows, repos } = feed.data;
  const { title, more } = heading(cards, repos?.length ?? null, sentOf);
  const job = cards.find((c) => c.job.id === opened)?.job;
  const isNew = !cards.length && !rows.length;
  return (
    <main className="page">
      {!(isNew && !repos?.length) && (
        <div className="top">
          <h1>{title}</h1>
          <p>{more}</p>
        </div>
      )}
      {cards.length > 0 && (
        <div className="cards">
          {cards.map((c) => (
            <Card key={c.project} card={c} sent={sentOf(c.job)} now={now} onOpen={() => (c.job.state === "working" ? go("live", { job: c.job.id }) : setOpened(c.job.id))} />
          ))}
        </div>
      )}
      {rows.length > 0 && <Rows data={feed.data} now={now} asked={repos?.length ? null : asked} />}
      {isNew && !repos?.length && <Empty title="No projects yet.">Ask {name} in Claude to do something in one of your projects, and it shows up here.</Empty>}
      {!!repos?.length && (
        <>
          <button className="btn all" aria-expanded={showsAll} onClick={() => setShowsAll(!showsAll)}>
            {showsAll ? "Hide the list" : `Show all ${plural(repos.length, "project")}`}
          </button>
          {showsAll && <All repos={repos} isShown={(project) => rows.some((r) => r.project === project)} asked={asked} />}
        </>
      )}
      {feed.problem && <Problem why={feed.problem} retry={feed.retry} />}
      {job && <JobSheet job={job} onClose={() => setOpened(null)} />}
    </main>
  );
}
