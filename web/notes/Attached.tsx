import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Media } from "../../lib/web/types.ts";
import { plural } from "../format.ts";
import { mediaUrl } from "./list.ts";

const CLOSE_MS = 180;
const TALL = 2.6;
const SWIPE = 50;

export function Preview({ note, file, isSmall }: { note: string; file: Media; isSmall: boolean }) {
  const [isBroken, setBroken] = useState(false);
  if (isBroken || file.kind === "audio")
    return (
      <span className="name">
        <span>{file.name}</span>
      </span>
    );
  if (file.kind === "video")
    return (
      <>
        <video src={`${mediaUrl(note, file)}#t=1`} preload="metadata" muted playsInline tabIndex={-1} onError={() => setBroken(true)} />
        <span className="caption">{file.name}</span>
      </>
    );
  return <img src={mediaUrl(note, file, isSmall)} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />;
}

const FEW = 8;
const columnsFor = (count: number) => (count < 4 ? count : count === 5 || count === 6 ? 3 : 4);

export function Gallery({ note, media, more, onOpen }: { note: string; media: Media[]; more: number; onOpen(name: string): void }) {
  const [isAll, setAll] = useState(false);
  if (!media.length && !more) return null;
  const shown = isAll ? media : media.slice(0, FEW);
  const hidden = media.length - shown.length;
  return (
    <section className="media" aria-label="Attached files">
      {media.length > 0 && (
        <ul className={media.length === 1 ? "one" : "gallery"} style={{ gridTemplateColumns: `repeat(${columnsFor(media.length)}, minmax(0, 1fr))` }}>
          {shown.map((file, i) => {
            const rest = hidden && i === FEW - 1 ? hidden + 1 : 0;
            const label = rest ? `Show ${rest} more` : `Open ${file.name}`;
            return (
              <li key={file.name}>
                <button className="clip" aria-label={label} title={rest ? label : file.name} onClick={() => (rest ? setAll(true) : onOpen(file.name))}>
                  <Preview key={file.at} note={note} file={file} isSmall={media.length > 2} />
                  {rest > 0 && <span className="others">+{rest}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {more > 0 && <p>{media.length ? `${plural(more, "more file")} in its folders` : `${plural(more, "file")} in its folders`}</p>}
    </section>
  );
}

function Picture({ src, name, onBroken }: { src: string; name: string; onBroken(): void }) {
  const [shape, setShape] = useState<"small" | "wide" | "tall">("small");
  const [isLarge, setLarge] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  const aim = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const img = picture.current;
    const stage = img?.parentElement;
    if (!isLarge || !aim.current || !img || !stage) return;
    stage.scrollTo(img.offsetWidth * aim.current.x - stage.clientWidth / 2, img.offsetHeight * aim.current.y - stage.clientHeight / 2);
  }, [isLarge]);

  const look = isLarge ? (shape === "tall" ? "to-width" : "to-size") : "to-fit";
  return (
    <img
      ref={picture}
      src={src}
      alt={name}
      className={`${look} ${shape === "small" ? "" : "zooms"}`}
      onError={onBroken}
      onClick={(e) => {
        if (shape === "small") return;
        const box = e.currentTarget.getBoundingClientRect();
        aim.current = { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
        setLarge(!isLarge);
      }}
      onLoad={({ currentTarget: img }) => {
        const isTall = img.naturalHeight / img.naturalWidth > TALL;
        const isCut = img.naturalWidth > img.clientWidth + 1 || img.naturalHeight > img.clientHeight + 1;
        setShape(isTall && isCut ? "tall" : isCut ? "wide" : "small");
        setLarge(isTall && isCut);
      }}
    />
  );
}

function Stage({ note, file }: { note: string; file: Media }) {
  const [isBroken, setBroken] = useState(false);
  const src = mediaUrl(note, file);
  if (isBroken) return <p>{file.name} could not be shown here.</p>;
  if (file.kind === "video") return <video src={src} controls autoPlay playsInline onError={() => setBroken(true)} />;
  if (file.kind === "audio") return <audio src={src} controls autoPlay onError={() => setBroken(true)} />;
  return <Picture src={src} name={file.name} onBroken={() => setBroken(true)} />;
}

export function Viewer({ note, media, at, onMove, onClose }: { note: string; media: Media[]; at: number; onMove(name: string): void; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number | null>(null);
  const file = media[at]!;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const close = () => {
    dialog.current?.close();
    setTimeout(onClose, CLOSE_MS);
  };
  const step = (by: number) => {
    const next = media[at + by];
    if (next) onMove(next.name);
  };

  return (
    <dialog
      ref={dialog}
      className="viewer"
      aria-label={file.name}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLMediaElement) return;
        if (e.key === "ArrowLeft") step(-1);
        if (e.key === "ArrowRight") step(1);
      }}
    >
      <header>
        <p>{file.name}</p>
        {media.length > 1 && (
          <span>
            {at + 1} of {media.length}
          </span>
        )}
        <button className="btn" onClick={close}>
          Close
        </button>
      </header>
      <div
        key={`${file.name} ${file.at}`}
        className="stage"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        onTouchStart={(e) => {
          const isStill = e.touches.length === 1 && e.currentTarget.scrollWidth <= e.currentTarget.clientWidth && !(e.target instanceof HTMLMediaElement);
          touch.current = isStill ? e.touches[0]!.clientX : null;
        }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const moved = e.changedTouches[0]!.clientX - touch.current;
          if (Math.abs(moved) > SWIPE) step(moved > 0 ? -1 : 1);
        }}
      >
        <Stage note={note} file={file} />
      </div>
      {media.length > 1 && (
        <>
          <button className="turn back-one" aria-label="Previous file" aria-disabled={at === 0} onClick={() => step(-1)} />
          <button className="turn next-one" aria-label="Next file" aria-disabled={at === media.length - 1} onClick={() => step(1)} />
        </>
      )}
    </dialog>
  );
}
