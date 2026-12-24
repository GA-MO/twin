import type { Media, NoteOptionRow, NoteRow } from "../../lib/web/types.ts";
import { claudeLink, useMe } from "../me.ts";
import { Preview } from "./Attached.tsx";
import { Html } from "./Html.tsx";

const LABEL_MAX = 18;
const columnsFor = (count: number) => (count === 2 || count === 4 ? 2 : 3);

type Props = { note: NoteRow; options: NoteOptionRow[]; media: Media[]; onOpen(name: string): void };

export function Options({ note, options, media, onOpen }: Props) {
  const { folder, canAct } = useMe();
  const isPicked = options.some((o) => o.state === "done");
  const canPick = canAct && !isPicked && note.status !== "done" && note.status !== "dropped";
  return (
    <ul className={`options of-${columnsFor(options.length)}`} aria-label="Options">
      {options.map((o, i) => {
        const file = media.find((m) => m.name === o.picture);
        const isMine = o.state === "done";
        return (
          <li key={i} className={isMine ? "chosen" : isPicked || o.state === "cut" ? "passed" : ""}>
            {file && (
              <button className="clip" aria-label={`Open ${o.title}`} onClick={() => onOpen(file.name)}>
                <Preview key={file.at} note={note.file} file={file} isSmall={false} />
              </button>
            )}
            <b>
              <Html html={o.name} />
              {isMine && <em>Picked</em>}
              {o.state === "cut" && <em>Ruled out</em>}
            </b>
            <p>
              <Html html={o.detail} />
            </p>
            {canPick && o.state === "open" && (
              <a className="btn" href={claudeLink(folder, `In notes/${note.file} I pick: ${o.label}`)} title="Opens in Claude" aria-label={`Pick ${o.title}`}>
                {o.title.length <= LABEL_MAX ? `Pick ${o.title}` : "Pick this"}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
