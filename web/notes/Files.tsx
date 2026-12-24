import { useState } from "react";
import type { Doc, Sheet as SheetData } from "../../lib/web/types.ts";
import { sheetUrl } from "../../lib/web/urls.ts";
import { useGet } from "../feed.ts";
import { mediaUrl } from "./list.ts";

const FIRST = 8;
const KB = 1024;

const sizeOf = (bytes: number) => (bytes < KB * KB ? `${Math.max(1, Math.round(bytes / KB))} KB` : `${(bytes / KB / KB).toFixed(1)} MB`);

function Cover({ note, file }: { note: string; file: Doc }) {
  const [isMissing, setMissing] = useState(file.kind !== "pdf");
  return isMissing ? null : <img src={mediaUrl(note, file, true)} alt="" loading="lazy" onError={() => setMissing(true)} />;
}

function Table({ note, file }: { note: string; file: Doc }) {
  const [isAll, setAll] = useState(false);
  const got = useGet<SheetData>(sheetUrl(note, file));
  if (got.state === "loading") return <p>Reading the table</p>;
  if (got.state === "failed")
    return (
      <p role="alert">
        This table could not be read.{" "}
        <button className="link" onClick={got.retry}>
          Try again
        </button>
      </p>
    );
  const { rows, of } = got.data;
  if (got.data.isTooLarge) return <p>This table is too large to show here.</p>;
  if (!rows.length) return <p>This table is empty.</p>;
  return (
    <>
      <div className="scroll">
        <table>
          <tbody>
            {(isAll ? rows : rows.slice(0, FIRST)).map((row, i) => (
              <tr key={i}>
                {row.map((cell, k) => (
                  <td key={k}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!isAll && rows.length > FIRST && (
        <button className="btn plain" onClick={() => setAll(true)}>
          {rows.length < of ? `Show the first ${rows.length} of ${of} rows` : `Show all ${rows.length} rows`}
        </button>
      )}
    </>
  );
}

function Sheet({ note, file, isFirst }: { note: string; file: Doc; isFirst: boolean }) {
  const [isOpen, setOpen] = useState(isFirst);
  return (
    <details className="csv" open={isOpen} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <b>{file.name}</b>
        <span>CSV, {sizeOf(file.size)}</span>
      </summary>
      {isOpen && <Table note={note} file={file} />}
    </details>
  );
}

export function Files({ note, docs }: { note: string; docs: Doc[] }) {
  const papers = docs.filter((d) => d.kind !== "csv");
  const sheets = docs.filter((d) => d.kind === "csv");
  return (
    <>
      {papers.length > 0 && (
        <ul className="papers" aria-label="Documents">
          {papers.map((d) => (
            <li key={d.name}>
              <a href={mediaUrl(note, d)} target="_blank" rel="noreferrer">
                <Cover key={d.at} note={note} file={d} />
                <b>{d.name}</b>
                <span>
                  {d.kind.toUpperCase()}, {sizeOf(d.size)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {sheets.map((d, i) => (
        <Sheet key={d.name} note={note} file={d} isFirst={i === 0} />
      ))}
    </>
  );
}
