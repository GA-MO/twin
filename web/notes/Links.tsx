import { type FocusEvent, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, useEffect, useState } from "react";
import type { NoteRow } from "../../lib/web/types.ts";
import { useGo } from "../route.ts";
import { aboutOf, datedOf, stateOf, waitOf } from "./list.ts";

const WIDTH = 380;
const EDGE = 12;
const ROOM = 170;
const FEW = 5;

type Spot = { file: string; left: number; at: { top: number } | { bottom: number } };

const linkAt = (target: EventTarget) => (target instanceof Element ? target.closest<HTMLElement>("a[data-note]") : null);

function spotOf(link: HTMLElement): Spot {
  const box = link.getClientRects()[0] ?? link.getBoundingClientRect();
  const left = Math.max(EDGE, Math.min(box.left - EDGE, innerWidth - WIDTH - EDGE));
  const isLow = innerHeight - box.bottom < ROOM && box.top > ROOM;
  return { file: link.dataset["note"]!, left, at: isLow ? { bottom: innerHeight - box.top + 8 } : { top: box.bottom + 8 } };
}

export function NoteLinks({ rowOf, now, children }: { rowOf: ReadonlyMap<string, NoteRow>; now: number; children: ReactNode }) {
  const go = useGo();
  const [spot, setSpot] = useState<Spot | null>(null);
  const isShown = spot !== null;
  useEffect(() => {
    if (!isShown) return;
    const hide = () => {
      const link = document.activeElement && linkAt(document.activeElement);
      setSpot((s) => (link && s && link.matches(":focus-visible") && link.dataset["note"] === s.file ? spotOf(link) : null));
    };
    addEventListener("scroll", hide, true);
    return () => removeEventListener("scroll", hide, true);
  }, [isShown]);

  const show = (e: PointerEvent | FocusEvent) => {
    const link = linkAt(e.target);
    if (link) setSpot(spotOf(link));
  };
  const open = (e: MouseEvent) => {
    const file = linkAt(e.target)?.dataset["note"];
    if (!file || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    go("notes", { note: file });
  };
  const note = spot && rowOf.get(spot.file);
  return (
    <div
      onClick={open}
      onPointerOver={(e) => e.pointerType === "mouse" && show(e)}
      onPointerOut={(e) => linkAt(e.target) && setSpot(null)}
      onFocus={(e) => e.target.matches(":focus-visible") && show(e)}
      onBlur={() => setSpot(null)}
      onKeyDown={(e: KeyboardEvent) => e.key === "Escape" && setSpot(null)}
    >
      {children}
      {spot && note && (
        <div className="peek" role="tooltip" style={{ left: spot.left, ...spot.at }}>
          <p>{aboutOf(note)}</p>
          <b>{note.title}</b>
          <p>
            <Standing note={note} now={now} rowOf={rowOf} />
          </p>
        </div>
      )}
    </div>
  );
}

function Standing({ note, now, rowOf }: { note: NoteRow; now: number; rowOf: ReadonlyMap<string, NoteRow> }) {
  const wait = waitOf(note, now);
  const next = note.replaced && rowOf.get(note.replaced);
  if (next) return <em>Replaced by {next.title}</em>;
  if (wait) return <em>Waiting for {wait.who}</em>;
  return <>{datedOf(note, now)}</>;
}

const hrefOf = (file: string) => `/notes?note=${encodeURIComponent(file)}`;

export function Replaced({ note, rowOf }: { note: NoteRow; rowOf: ReadonlyMap<string, NoteRow> }) {
  const next = note.replaced && rowOf.get(note.replaced);
  if (!next) return null;
  return (
    <p className="swapped">
      Replaced by{" "}
      <a data-note={next.file} href={hrefOf(next.file)}>
        {next.title}
      </a>
    </p>
  );
}

export function Mentions({ files, rowOf, now }: { files: string[]; rowOf: ReadonlyMap<string, NoteRow>; now: number }) {
  const [isAll, setAll] = useState(false);
  const notes = files.flatMap((f) => rowOf.get(f) ?? []);
  if (!notes.length) return null;
  return (
    <section className="mentions">
      <h2>Notes that mention this</h2>
      <ul>
        {(isAll ? notes : notes.slice(0, FEW)).map((n) => (
          <li key={n.file} className={stateOf(n)}>
            <a data-note={n.file} href={hrefOf(n.file)}>
              {n.title}
            </a>
            <span>
              {aboutOf(n)}, {datedOf(n, now).replace(/^./, (c) => c.toLowerCase())}
            </span>
          </li>
        ))}
      </ul>
      {!isAll && notes.length > FEW && (
        <button className="btn plain" onClick={() => setAll(true)}>
          Show all {notes.length}
        </button>
      )}
    </section>
  );
}
