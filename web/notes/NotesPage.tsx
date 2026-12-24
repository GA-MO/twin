import { Fragment, type MouseEvent, type ReactNode, useDeferredValue, useEffect, useState } from "react";
import { flippedStep, type NoteStep } from "../../lib/note-shape.ts";
import type { Job, NoteDetail, NoteKind, NoteRow, NotesData, SearchHit } from "../../lib/web/types.ts";
import { notesAct, stepAct, useFeed, useGet, useNow, useSent } from "../feed.ts";
import { doingNow, plural } from "../format.ts";
import { Face } from "../live/Face.tsx";
import { moodOf } from "../live/scene.ts";
import { useMe } from "../me.ts";
import { OwnButtons } from "../my/OwnButtons.tsx";
import { useGo } from "../route.ts";
import { JobSheet } from "../ui/JobSheet.tsx";
import { openLabel, Said } from "../ui/Need.tsx";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";
import { Gallery, Viewer } from "./Attached.tsx";
import { aboutOf, asideOf, attachedOf, type Changes, changesFor, datedOf, groups, heading, type Move, MOVE_ORDER, MOVES, saidOf, shortTitle, tabsOf, type Turn, TURNS, turnOf, undoOf, whenOf } from "./list.ts";
import { Files } from "./Files.tsx";
import { Mentions, NoteLinks, Replaced } from "./Links.tsx";
import { Parts } from "./Parts.tsx";
import { Prose } from "./Prose.tsx";
import { Ring } from "./Ring.tsx";
import { useIsWide } from "../ui/wide.ts";

function useLater<T>(value: T, ms: number): T {
  const [late, setLate] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setLate(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return late;
}

type RowProps = { note: NoteRow; turn: Turn | null; line?: string; isOn: boolean; isLeaving: boolean; now: number; onOpen(): void; pick: { isPicked: boolean; onPick(): void } | null };

function Aside({ note, turn, now }: { note: NoteRow; turn: Turn; now: number }) {
  const { who, when, isLate } = asideOf(note, turn, now);
  if (!who && !when) return null;
  return (
    <em className={isLate ? "over" : ""}>
      {who && <bdi>{who}</bdi>}
      {who && when ? `, ${when}` : when}
    </em>
  );
}

function Row({ note, turn, line, isOn, isLeaving, now, onOpen, pick }: RowProps) {
  const isFound = line !== undefined || turn === null;
  const look = ["nr", isFound ? "nr-found" : turn === "you" ? "nr-own" : "nr-slim", turn === null && "closed", isLeaving && "leaving"].filter(Boolean).join(" ");
  const when = whenOf(note, now);
  const inside = isFound ? (
    <>
      <b>{note.title}</b>
      <em className={when.tone === "late" ? "over" : ""}>{when.text}</em>
      <span>{line || [aboutOf(note), attachedOf(note), turn === null && "closed"].filter(Boolean).join(", ")}</span>
    </>
  ) : (
    <>
      <b>{turn === "them" ? note.title : shortTitle(note)}</b>
      <Aside note={note} turn={turn} now={now} />
      {turn === "you" && (note.next || note.project) && (
        <span>
          {note.next && <mark>{note.next}</mark>} {note.project && <bdi>{note.project}</bdi>}
        </span>
      )}
    </>
  );
  if (pick)
    return (
      <li>
        <label className={`${look} pick`} data-turn={turn}>
          <input type="checkbox" checked={pick.isPicked} onChange={pick.onPick} />
          {inside}
        </label>
      </li>
    );
  return (
    <li>
      <a
        href={`/notes?note=${encodeURIComponent(note.file)}`}
        className={look}
        data-turn={turn}
        aria-current={isOn ? "true" : undefined}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          onOpen();
        }}
      >
        {note.steps && turn ? <Ring {...note.steps} /> : <i aria-hidden />}
        {inside}
      </a>
    </li>
  );
}

function RelatedJob({ job, onOpen }: { job: Job; onOpen(): void }) {
  const sent = useSent()(job);
  const go = useGo();
  const { need } = job;
  const isAsking = need !== null && job.state !== "paused" && !sent;
  const questions = need?.kind === "question" ? need.list : [];
  const title =
    job.state === "working"
      ? "A job is working on this note."
      : job.state === "paused"
        ? "A job on this note is paused."
        : questions.length
          ? `A job on this note needs ${plural(questions.length, "answer")}.`
          : need?.kind === "stuck"
            ? "A job on this note is stuck."
            : need
              ? "A job on this note needs you."
              : "A job on this note is finished.";
  return (
    <section className={`box ${isAsking ? "ask" : ""}`}>
      <h3>
        <Face who="worker" mood={moodOf(job, sent)} size={34} id={job.id} />
        {title}
      </h3>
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
        <p>{need?.text || doingNow(job)}</p>
      )}
      {sent ? (
        <Said job={job} sent={sent} />
      ) : (
        <div className="row">
          <button className={`btn ${isAsking ? "main" : ""}`} onClick={() => (job.state === "working" ? go("live", { job: job.id }) : onOpen())}>
            {job.state === "working" ? "See it live" : job.state === "paused" ? "Carry on" : need ? openLabel(need) : "See what it did"}
          </button>
        </div>
      )}
    </section>
  );
}

function Reading({ row, turn, rowOf, jobs, now, isFound, isBusy, onMove, onFlip, onJob, children }: { row: NoteRow; turn: Turn | null; rowOf: ReadonlyMap<string, NoteRow>; jobs: Job[]; now: number; isFound: boolean; isBusy: boolean; onMove: ((move: Move) => void) | null; onFlip(at: number, step: NoteStep): Promise<boolean>; onJob(id: string): void; children?: ReactNode }) {
  const got = useGet<NoteDetail>(`/api/note/${encodeURIComponent(row.file)}`, `${row.changedAt} ${row.mediaStamp}`);
  const [viewed, setViewed] = useState<{ name: string; opened: number } | null>(null);
  const [isWhole, setWhole] = useState(false);
  const media = got.state === "ready" ? got.data.media : [];
  const at = media.findIndex((m) => m.name === viewed?.name);
  if (got.state === "ready" && viewed && at < 0) setViewed(null);
  const view = (name: string) => setViewed({ name, opened: performance.now() });
  const when = whenOf(row, now);
  const { canAct } = useMe();
  const openNamed = (e: MouseEvent) => {
    const index = e.target instanceof Element && e.target.closest("[data-media]")?.getAttribute("data-media");
    const file = index ? media[Number(index)] : undefined;
    if (file) view(file.name);
  };
  const whole = got.state === "ready" && (got.data.html.trim() || media.some((m) => !m.isPlaced) || got.data.more > 0 || got.data.docs.length > 0) && (
    <>
      <Gallery note={row.file} media={media.filter((m) => !m.isPlaced)} more={got.data.more} onOpen={view} />
      {got.data.html.trim() && <Prose html={got.data.html} />}
      <Files note={row.file} docs={got.data.docs} />
    </>
  );
  return (
    <article className="read" data-turn={turn}>
      {children}
      <header>
        <p>{aboutOf(row)}</p>
        {canAct && onMove && <Moves notes={[row]} isBusy={isBusy} onMove={onMove} />}
      </header>
      <h1>{row.title}</h1>
      <p className="dated">
        {when.tone === "late" && <em>{when.text}</em>} {datedOf(row, now)}
      </p>
      <NoteLinks rowOf={rowOf} now={now}>
        <Replaced note={row} rowOf={rowOf} />
      </NoteLinks>
      <OwnButtons at={{ on: "note", note: row.file, title: row.title, kind: row.kind, project: row.project ?? "" }} />
      {jobs.map((j) => (
        <RelatedJob key={j.id} job={j} onOpen={() => onJob(j.id)} />
      ))}
      {got.state === "ready" && (
        <NoteLinks rowOf={rowOf} now={now}>
          <div onClick={openNamed}>
            {got.data.parts && <Parts note={row} parts={got.data.parts} media={media} now={now} onOpen={view} onFlip={onFlip} />}
            {got.data.parts && whole ? (
              <details className="whole" open={isWhole || isFound} onToggle={(e) => setWhole(e.currentTarget.open)}>
                <summary className="btn">Read the whole note</summary>
                {whole}
              </details>
            ) : (
              whole || (!got.data.parts && <p className="prose">This note has only a title.</p>)
            )}
          </div>
          <Mentions files={got.data.mentions} rowOf={rowOf} now={now} />
        </NoteLinks>
      )}
      {viewed && at >= 0 && (
        <Viewer key={viewed.opened} note={row.file} media={media} at={at} onMove={(name) => setViewed({ ...viewed, name })} onClose={() => setViewed((v) => (v?.opened === viewed.opened ? null : v))} />
      )}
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

function Moves({ notes, isBusy, onMove }: { notes: NoteRow[]; isBusy: boolean; onMove(move: Move): void }) {
  return (
    <div className="moves">
      {MOVE_ORDER.flatMap((move) => {
        const { length } = changesFor(move, notes);
        return length
          ? [
              <button key={move} className={move === "done" ? "btn main" : "btn"} disabled={isBusy} onClick={() => onMove(move)}>
                {length < notes.length ? `${MOVES[move].label} ${length}` : MOVES[move].label}
              </button>,
            ]
          : [];
      })}
    </div>
  );
}

type Told = { id: number; text: string; undo: (() => void) | null };
const TOLD_MS = 12_000;

function useMoves() {
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const [told, setTold] = useState<Told | null>(null);
  useEffect(() => {
    if (!told) return;
    const t = setTimeout(() => setTold(null), TOLD_MS);
    return () => clearTimeout(t);
  }, [told]);
  const tell = (text: string, undo: (() => void) | null) => setTold({ id: Date.now(), text, undo });
  const send = async (changes: Changes, text: string, canUndo: boolean): Promise<boolean> => {
    setLeaving(new Set(changes.map((c) => c.file)));
    const result = await notesAct({ changes });
    setLeaving(new Set());
    const back = () => void send(undoOf(changes), changes.length === 1 ? "Put back" : `${plural(changes.length, "note")} put back`, false);
    if (result.ok) tell(text, canUndo ? back : null);
    else tell(result.why, canUndo || result.moved ? null : () => void send(changes, text, false));
    return result.ok;
  };
  const flip = async (file: string, at: number, step: NoteStep, canUndo = true): Promise<boolean> => {
    const result = await stepAct({ file, at, line: step.line });
    const back = flippedStep(step);
    if (result.ok) tell(back.state === "done" ? "Step done" : "Step open again", canUndo ? () => void flip(file, at, back, false) : null);
    else tell(result.why, null);
    return result.ok;
  };
  return {
    leaving,
    told,
    flip,
    dismiss: () => setTold(null),
    move: (move: Move, notes: NoteRow[]) => {
      const changes = changesFor(move, notes);
      return send(changes, saidOf(move, changes.length), true);
    },
  };
}

function Loading() {
  return (
    <main className="page bare" aria-label="Loading">
      <div className="top bones">
        <Bone w={210} h={26} />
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

  const { closed, ...open } = groups(data.notes, kind, data.today);
  const rails = (["you", "them", "rest", "kept"] as const).flatMap((turn) => (open[turn].length ? [{ turn, notes: open[turn] }] : []));
  const inRails = rails.flatMap((r) => r.notes);
  const { canAct } = useMe();
  const { leaving, told, flip, dismiss, move } = useMoves();
  const [chosen, setChosen] = useState<ReadonlySet<string> | null>(null);
  const rowOf = new Map(data.notes.map((n) => [n.file, n]));
  const hits = query && found.state === "ready" ? found.data.flatMap((h) => (rowOf.has(h.file) ? [{ row: rowOf.get(h.file)!, line: h.line }] : [])) : null;
  const first = hits ? hits[0]?.row : (inRails[0] ?? closed[0]);
  const picked = file ? rowOf.get(file) : undefined;
  const shown = !isWide ? picked : picked && (!hits || hits.some((h) => h.row === picked)) ? picked : file && !picked && !hits ? undefined : first;
  const isGone = file !== null && !picked;
  const job = data.jobs.find((j) => j.job.id === opened)?.job;
  const read = (row: NoteRow) => go("notes", { note: row.file });
  const row = (n: NoteRow, line?: string) => (
    <Row
      key={n.file}
      note={n}
      turn={turnOf(n, data.today)}
      isOn={isWide && n === shown}
      isLeaving={leaving.has(n.file)}
      now={now}
      onOpen={() => read(n)}
      pick={chosen && { isPicked: chosen.has(n.file), onPick: () => setChosen(chosen.has(n.file) ? new Set([...chosen].filter((f) => f !== n.file)) : new Set([...chosen, n.file])) }}
      {...(line === undefined ? {} : { line })}
    />
  );
  const listed = query ? (hits ?? []).map((h) => h.row) : inRails;
  const chosenRows = chosen ? data.notes.filter((n) => chosen.has(n.file)) : [];
  const inList = new Set(listed.map((n) => n.file));
  const hasAll = listed.length > 0 && listed.every((n) => chosen?.has(n.file));

  const reading = shown && (
    <Reading key={shown.file} row={shown} turn={turnOf(shown, data.today)} rowOf={rowOf} jobs={data.jobs.filter((j) => j.note === shown.file).map((j) => j.job)} now={now} isFound={query !== ""} isBusy={leaving.size > 0} onMove={chosen && isWide ? null : (m) => void move(m, [shown]).then((isDone) => isDone && read(shown))} onFlip={(at, step) => flip(shown.file, at, step)} onJob={setOpened}>
      {!isWide && (
        <button className="btn plain back" onClick={() => go("notes")}>
          All notes
        </button>
      )}
    </Reading>
  );
  const sheet = job && <JobSheet job={job} onClose={() => setOpened(null)} />;
  const toast = told && (
    <div className="problem told" role="status" key={told.id}>
      <span>{told.text}</span>
      <button className="link" onClick={() => {
          dismiss();
          told.undo?.();
        }}>
        {told.undo ? "Undo" : "OK"}
      </button>
    </div>
  );
  if (!isWide && shown)
    return (
      <main className="page bare">
        {reading}
        {toast || problem}
        {sheet}
      </main>
    );

  return (
    <main className="page bare notes">
      <div className="top">
        <h1>{heading(data.notes, data.today)}</h1>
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
        <div className="seek">
          <input className="find" type="search" placeholder="Search every note" aria-label="Search every note" value={text} onChange={(e) => setText(e.target.value)} />
          {canAct && (
            <button className="btn plain" aria-pressed={chosen !== null} onClick={() => setChosen(chosen ? null : new Set())}>
              {chosen ? "Cancel" : "Select"}
            </button>
          )}
        </div>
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
              {rails.map(({ turn, notes }, i) => (
                <Fragment key={turn}>
                  {(i > 0 || turn === "you" || turn === "them") && (
                    <h2>
                      {TURNS[turn]} <span>{notes.length}</span>
                    </h2>
                  )}
                  <ul className="rail" aria-label={TURNS[turn]}>
                    {notes.map((n) => row(n))}
                  </ul>
                </Fragment>
              ))}
              {!rails.length && <p className="none">No open notes of this kind.</p>}
              <More key={kind ?? "all"} rows={closed} label={`${plural(closed.length, "closed note")}`} render={(n) => row(n)} />
              {data.problems.length > 0 && (
                <>
                  <h2>Could not be read</h2>
                  <ul>
                    {data.problems.map((p) => (
                      <li key={p.file} className="nr nr-found" data-turn="you">
                        <i aria-hidden />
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
        {isWide && (
          <div className="panel" data-under={Math.min(2, listed.length - 1)}>
            {reading}
          </div>
        )}
      </div>
      <div className="foot">
        {toast || problem}
        {chosen && (
          <div className="problem picks" role="group" aria-label="Notes you selected">
            <span aria-live="polite">{chosenRows.length ? `${chosenRows.length} selected` : "Pick the notes to close"}</span>
            {listed.length > 0 && (
              <button className="link" onClick={() => setChosen(hasAll ? new Set([...chosen].filter((f) => !inList.has(f))) : new Set([...chosen, ...inList]))}>
                {hasAll ? "Clear" : `Select all ${listed.length}`}
              </button>
            )}
            {chosenRows.length > 0 && <Moves notes={chosenRows} isBusy={leaving.size > 0} onMove={(m) => void move(m, chosenRows).then((isDone) => isDone && setChosen(null))} />}
          </div>
        )}
      </div>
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
