import { type ReactNode, useDeferredValue, useEffect, useState, useSyncExternalStore } from "react";
import type { Job, NoteDetail, NoteKind, NoteRow, NotesData, SearchHit } from "../../lib/web/types.ts";
import { useFeed, useGet, useNow, useSent } from "../feed.ts";
import { dayName, localDay, plural } from "../format.ts";
import { useMe } from "../me.ts";
import { useGo } from "../route.ts";
import { JobSheet } from "../ui/JobSheet.tsx";
import { openLabel, Said } from "../ui/Need.tsx";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";
import { groups, heading, KIND, tabsOf, whenOf } from "./list.ts";

const wide = matchMedia("(min-width:981px)");
const useIsWide = () =>
  useSyncExternalStore(
    (l) => {
      wide.addEventListener("change", l);
      return () => wide.removeEventListener("change", l);
    },
    () => wide.matches,
  );

function useLater<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return late;
}

function Row({ note, line, isOn, now, onOpen }: { note: NoteRow; line?: string; isOn: boolean; now: number; onOpen(): void }) {
  const when = whenOf(note, now);
  const about = `${KIND[note.kind]}${note.project ? `, ${note.project}` : ""}${note.isOpen ? "" : ", closed"}`;
  return (
    <li>
      <a
        href={`/notes?note=${encodeURIComponent(note.file)}`}
        className={`nr ${note.isOpen ? "" : "closed"}`}
        aria-current={isOn ? "true" : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onOpen();
        }}
      >
        <b>{note.title}</b>
        <em className={when.isLate ? "late" : ""}>{when.text}</em>
        <span>{line || about}</span>
      </a>
    </li>
  );
}

function RelatedJob({ job, onOpen }: { job: Job; onOpen(): void }) {
  const sent = useSent()(job);
  const go = useGo();
  const { need } = job;
  const isAsking = need !== null && !sent;
  const questions = need?.kind === "question" ? need.list : [];
  const title =
    job.state === "working"
      ? "A job is working on this note."
      : questions.length
        ? `A job on this note needs ${plural(questions.length, "answer")}.`
        : need?.kind === "stuck"
          ? "A job on this note is stuck."
          : need
            ? "A job on this note needs you."
            : "A job on this note is finished.";
  return (
    <section className={`box ${isAsking ? "ask" : ""}`}>
      <h3>{title}</h3>
      {questions.length ? (
        <ol>
          {questions.map((q, i) => (
            <li key={i}>
              <span>{i + 1}</span>
              {q}
            </li>
          ))}
        </ol>
      ) : (
        <p>{need?.text || job.now}</p>
      )}
      {sent ? (
        <Said job={job} sent={sent} />
      ) : (
        <div className="row">
          <button className={`btn ${isAsking ? "main" : ""}`} onClick={() => (job.state === "working" ? go("live", { job: job.id }) : onOpen())}>
            {job.state === "working" ? "See it live" : need ? openLabel(need) : "See what it did"}
          </button>
        </div>
      )}
    </section>
  );
}

function Reading({ row, jobs, now, onJob, children }: { row: NoteRow; jobs: Job[]; now: number; onJob(id: string): void; children?: ReactNode }) {
  const got = useGet<NoteDetail>(`/api/note/${encodeURIComponent(row.file)}`, row.changedAt);
  const when = whenOf(row, now);
  return (
    <article className="read" key={row.file}>
      {children}
      <h1>{row.title}</h1>
      <p className="meta">
        {[KIND[row.kind], row.project, row.due && row.isOpen ? `due ${dayName(localDay(row.due), now)}` : `written ${dayName(localDay(row.date), now)}`].filter(Boolean).join(", ")}
        {when.isLate && (
          <>
            , <em>{when.text}</em>
          </>
        )}
        {!row.isOpen && got.state === "ready" && `, ${got.data.status}`}
      </p>
      {jobs.map((j) => (
        <RelatedJob key={j.id} job={j} onOpen={() => onJob(j.id)} />
      ))}
      {got.state === "ready" && (got.data.html.trim() ? <div className="prose" dangerouslySetInnerHTML={{ __html: got.data.html }} /> : <p className="prose">This note has only a title.</p>)}
      {got.state === "ready" && got.data.source && (
        <p className="ref">
          From{" "}
          {/^https?:\/\//.test(got.data.source) ? (
            <a href={got.data.source} target="_blank" rel="noreferrer">
              {got.data.source}
            </a>
          ) : (
            got.data.source
          )}
        </p>
      )}
      {got.state === "loading" && (
        <div className="bones">
          <Bone w="100%" />
          <Bone w="94%" />
          <Bone w="70%" />
        </div>
      )}
      {got.state === "failed" && (
        <p className="prose" role="alert">
          {got.why}{" "}
          <button className="link" onClick={got.retry}>
            Try again
          </button>
        </p>
      )}
    </article>
  );
}

function Loading() {
  return (
    <main className="page" aria-label="Loading">
      <div className="top bones">
        <Bone w={210} h={26} />
        <Bone w={150} />
      </div>
      <div className="bones rows-loading">
        {[70, 55, 64, 48, 60, 52].map((w, i) => (
          <Bone key={i} w={`${w}%`} h={42} />
        ))}
      </div>
    </main>
  );
}

const BATCH = 30;

function More({ rows, label, render }: { rows: NoteRow[]; label: string; render(row: NoteRow): ReactNode }) {
  const [count, setCount] = useState(0);
  if (!rows.length) return null;
  const left = rows.length - count;
  return (
    <>
      {count > 0 && <h2>Closed</h2>}
      <ul>{rows.slice(0, count).map(render)}</ul>
      {left > 0 && (
        <button className="btn plain more" onClick={() => setCount(count + BATCH)}>
          {count ? `Show ${Math.min(left, BATCH)} more` : `Show ${label}`}
        </button>
      )}
    </>
  );
}

function View({ data, file, problem }: { data: NotesData; file: string | null; problem: ReactNode }) {
  const now = useNow();
  const go = useGo();
  const isWide = useIsWide();
  const [kind, setKind] = useState<NoteKind | null>(null);
  const [text, setText] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const query = useLater(useDeferredValue(text.trim()), 140);
  const found = useGet<SearchHit[]>(query ? `/api/search?q=${encodeURIComponent(query)}` : null, data.notes.length);

  const { title, more } = heading(data.notes, data.today);
  const { due, recent, closed } = groups(data.notes, kind);
  const rowOf = new Map(data.notes.map((n) => [n.file, n]));
  const hits = query && found.state === "ready" ? found.data.flatMap((h) => (rowOf.has(h.file) ? [{ row: rowOf.get(h.file)!, line: h.line }] : [])) : null;
  const first = hits ? hits[0]?.row : (due[0] ?? recent[0] ?? closed[0]);
  const picked = file ? rowOf.get(file) : undefined;
  const shown = !isWide ? picked : picked && (!hits || hits.some((h) => h.row === picked)) ? picked : file && !picked && !hits ? undefined : first;
  const isGone = file !== null && !picked;
  const job = data.jobs.find((j) => j.job.id === opened)?.job;
  const open = (row: NoteRow) => go("notes", { note: row.file });
  const row = (n: NoteRow, line?: string) => <Row key={n.file} note={n} isOn={isWide && n === shown} now={now} onOpen={() => open(n)} {...(line ? { line } : {})} />;

  const reading = shown && (
    <Reading row={shown} jobs={data.jobs.filter((j) => j.note === shown.file).map((j) => j.job)} now={now} onJob={setOpened}>
      {!isWide && (
        <button className="btn plain back" onClick={() => go("notes")}>
          All notes
        </button>
      )}
    </Reading>
  );
  const sheet = job && <JobSheet job={job} onClose={() => setOpened(null)} />;
  if (!isWide && shown)
    return (
      <main className="page">
        {reading}
        {problem}
        {sheet}
      </main>
    );

  return (
    <main className="page notes">
      <div className="top">
        <h1>{title}</h1>
        <p>{more}</p>
      </div>
      <div className="tools">
        <div className="tabs" role="group" aria-label="Kind of note">
          <button aria-pressed={kind === null} onClick={() => setKind(null)}>
            All open
          </button>
          {tabsOf(data.notes).map((t) => (
            <button key={t.kind} aria-pressed={kind === t.kind} onClick={() => setKind(t.kind)}>
              {t.name}
              <i>{t.count}</i>
            </button>
          ))}
        </div>
        <input className="find" type="search" placeholder="Search every note" aria-label="Search every note" value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <div className="split">
        <div className="col">
          {query ? (
            <>
              <h2 aria-live="polite">{hits ? (hits.length ? plural(hits.length, "note") : `No note mentions “${query}”.`) : "Searching"}</h2>
              <ul>{hits?.map((h) => row(h.row, h.line))}</ul>
            </>
          ) : (
            <>
              {isGone && <p className="none">That note is not here any more.</p>}
              {due.length > 0 && <h2>Due</h2>}
              <ul>{due.map((n) => row(n))}</ul>
              {recent.length > 0 && <h2>Recent</h2>}
              <ul>{recent.map((n) => row(n))}</ul>
              {!due.length && !recent.length && <p className="none">No open notes of this kind.</p>}
              <More key={kind ?? "all"} rows={closed} label={`${plural(closed.length, "closed note")}`} render={(n) => row(n)} />
              {data.problems.length > 0 && (
                <>
                  <h2>Could not be read</h2>
                  <ul>
                    {data.problems.map((p) => (
                      <li key={p.file} className="nr">
                        <b>{p.file}</b>
                        <span>{p.problem}</span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </>
          )}
        </div>
        {isWide && <div className="panel">{reading}</div>}
      </div>
      {problem}
      {sheet}
    </main>
  );
}

export function NotesPage({ note }: { note: string | null }) {
  const feed = useFeed("notes");
  const { name } = useMe();
  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;
  if (!feed.data.notes.length && !feed.data.problems.length) return <Empty title="No notes yet.">Tell {name} in Claude to remember something, a decision or an idea, and it is written down here.</Empty>;
  return <View data={feed.data} file={note} problem={feed.problem && <Problem why={feed.problem} retry={feed.retry} />} />;
}
