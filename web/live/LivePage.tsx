import { type PointerEvent as ReactPointer, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Chat, Job, LiveData } from "../../lib/web/types.ts";
import { useFeed, useNow, useSent } from "../feed.ts";
import { useMe } from "../me.ts";
import { JobSheet, type Tab } from "../ui/JobSheet.tsx";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";
import { AskCard } from "./AskCard.tsx";
import { type Board, chatKey, createBoard, helpedKey } from "./board.ts";
import { Face } from "./Face.tsx";
import { FACE } from "./geometry.ts";
import { Helped, JobCard, SubCard } from "./JobCard.tsx";
import { chatNote, headline, isAsleep, isOver, isWaiting, MAX_SUBS, needsYou, type SentOf, shownSubs, tally, toModel, visible } from "./scene.ts";

const PHONE = "(max-width:720px)";
const phone = matchMedia(PHONE);
const DRAG_FROM = 4;

const useIsPhone = () =>
  useSyncExternalStore(
    (l) => {
      phone.addEventListener("change", l);
      return () => phone.removeEventListener("change", l);
    },
    () => phone.matches,
  );

function Boss({ chat, sent, size, now }: { chat: Chat; sent: Job[]; size: number; now: number }) {
  const { name } = useMe();
  const isShut = !chat.isOpen && chat.id !== "none" && chat.name !== "Closed chat";
  return (
    <div className="boss">
      <Face who="twin" mood={chat.ask ? "ask" : chat.isOpen ? "look" : "done"} size={size} id={chat.id} />
      <div>
        <b>{name}</b>
        <span className="chat" title={chat.name}>
          {chat.name}
        </span>
        <span>
          {isShut && "Closed chat. "}
          {chatNote(sent)}
        </span>
        {chat.ask && <AskCard ask={chat.ask} now={now} />}
      </div>
    </div>
  );
}

const isControl = (target: EventTarget) => target instanceof Element && target.closest("button,a,textarea,.subs") !== null;

const sentBy = (data: LiveData, chat: Chat) => data.chats.find((c) => c.id === chat.id)?.jobs ?? [];

function Head({ data, sentOf, showsOver, onShowOver, children }: { data: LiveData; sentOf: SentOf; showsOver: boolean; onShowOver(): void; children?: React.ReactNode }) {
  const h = headline(tally(data, sentOf));
  return (
    <>
      <h1>{h.title}</h1>
      <p>
        {h.more} {h.over}{" "}
        {h.over && (
          <button className="link" onClick={onShowOver}>
            {showsOver ? "Hide" : "Show"}
          </button>
        )}
      </p>
      {!data.seesChats && <p>Could not check which chats are open, so their questions may be missing here.</p>}
      {children}
    </>
  );
}

type ViewProps = { data: LiveData; chats: Chat[]; opened: string | null; setOpened(id: string | null): void; onDetails(id: string, at?: Tab): void; sentOf: SentOf; showsOver: boolean; onShowOver(): void; asked: string | null; now: number };

function BoardView({ data, chats, opened, setOpened, onDetails, sentOf, showsOver, onShowOver, asked, now }: ViewProps) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const percent = useRef<HTMLSpanElement>(null);
  const board = useRef<Board | null>(null);
  const [isCrowded, setCrowded] = useState(false);
  const [isAway, setAway] = useState(false);
  const [isUsed, setUsed] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const press = useRef<{ x: number; y: number; isDrag: boolean } | null>(null);

  useLayoutEffect(() => {
    const b = createBoard(root.current!, canvas.current!, world.current!, head.current!, {
      onZoom: (p) => void (percent.current!.textContent = `${p}%`),
      onCrowded: setCrowded,
      onAway: setAway,
      onUsed: () => setUsed(true),
    });
    board.current = b;
    b.resize();
    const watcher = new ResizeObserver(() => b.resize());
    watcher.observe(root.current!);
    return () => {
      watcher.disconnect();
      b.destroy();
    };
  }, []);

  useLayoutEffect(() => {
    board.current?.sync(toModel(chats, opened, sentOf));
  });

  useEffect(() => {
    if (asked) board.current?.show(asked);
  }, [asked]);

  useEffect(() => {
    const wheel = (e: WheelEvent) => {
      if (e.target instanceof Element && e.target.closest("dialog")) return;
      e.preventDefault();
      const d = Math.max(-120, Math.min(120, e.deltaMode ? e.deltaY * 30 : e.deltaY));
      board.current?.zoomBy(Math.exp(-d * (e.ctrlKey ? 0.012 : 0.0022)), e.clientX, e.clientY);
    };
    const el = root.current!;
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector("dialog[open]") || (e.target instanceof Element && e.target.closest("input,textarea"))) return;
      if (e.key === "Escape" && opened) setOpened(null);
      else if (e.key === "0") home();
      else if (e.key === "=" || e.key === "+") board.current?.zoomBy(1.25);
      else if (e.key === "-") board.current?.zoomBy(0.8);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  const home = () => {
    setUsed(false);
    if (opened) setOpened(null);
    board.current?.home();
  };

  const down = (e: ReactPointer) => {
    if (e.button) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    press.current = { x: e.clientX, y: e.clientY, isDrag: pointers.current.size > 1 };
    board.current?.hold();
  };

  const moveTo = (e: ReactPointer) => {
    const was = pointers.current.get(e.pointerId);
    const p = press.current;
    if (!was || !p) return;
    const other = [...pointers.current].find(([id]) => id !== e.pointerId)?.[1];
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (other) {
      p.isDrag = true;
      const scale = Math.hypot(e.clientX - other.x, e.clientY - other.y) / Math.max(1, Math.hypot(was.x - other.x, was.y - other.y));
      board.current?.pinch(scale, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2, (e.clientX - was.x) / 2, (e.clientY - was.y) / 2);
      return;
    }
    if (!p.isDrag) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_FROM) return;
      p.isDrag = true;
      root.current!.setPointerCapture(e.pointerId);
      root.current!.classList.add("dragging");
    }
    board.current?.drag(e.clientX, e.clientY, e.timeStamp);
  };

  const up = (e: ReactPointer) => {
    pointers.current.delete(e.pointerId);
    root.current!.classList.remove("dragging");
    board.current?.release(e.timeStamp);
  };

  const pressJob = (job: Job) => (e: { target: EventTarget }) => {
    if (press.current?.isDrag || isControl(e.target)) return;
    if (job.subs.length) setOpened(opened === job.id ? null : job.id);
    else onDetails(job.id);
  };

  const older = Math.max(0, (chats.flatMap((c) => c.jobs).find((j) => j.id === opened)?.subs.length ?? 0) - MAX_SUBS);
  const openedChat = chats.find((c) => c.jobs.some((j) => j.id === opened));
  return (
    <>
      <div
        ref={root}
        className="board"
        onPointerDown={down}
        onPointerMove={moveTo}
        onPointerUp={up}
        onPointerCancel={up}
        onScroll={(e) => e.currentTarget.scrollTo(0, 0)}
        onClickCapture={(e) => {
          if (e.detail === 0) press.current = null;
          else if (press.current?.isDrag) e.stopPropagation();
        }}
        onClick={(e) => {
          if (opened && e.target instanceof Element && !e.target.closest(".node")) setOpened(null);
        }}
        onFocus={(e) => {
          const key = e.target instanceof Element && e.target.matches(":focus-visible") ? e.target.closest<HTMLElement>("[data-job]")?.dataset["job"] : undefined;
          if (key && !board.current?.isVisible(key)) board.current?.show(key);
        }}
      >
        <canvas ref={canvas} aria-hidden="true" />
        <div ref={world} className="world">
          <div className="node">
            <div className="you in">You</div>
          </div>
          {chats.map((c) => (
            <div key={c.id} className={`node dimmer ${opened && c !== openedChat ? "dim" : ""}`} data-node={chatKey(c.id)}>
              <div className="in d1">
                <Boss chat={c} sent={sentBy(data, c)} size={FACE} now={now} />
              </div>
            </div>
          ))}
          {chats.flatMap((c) =>
            c.jobs.flatMap((j) => [
              j.answers.twin > 0 && (
                <div key={helpedKey(j.id)} className={`node dimmer ${opened && opened !== j.id ? "dim" : ""}`} data-node={helpedKey(j.id)} data-job={j.id}>
                  <div className="in d2">
                    <Helped job={j} onOpen={() => onDetails(j.id, "answers")} />
                  </div>
                </div>
              ),
              <div
                key={j.id}
                className={`node dimmer ${opened && opened !== j.id ? "dim" : ""}`}
                data-node={j.id}
                data-job={j.id}
                onClick={pressJob(j)}
                onPointerEnter={() => board.current?.hover(j.id)}
                onPointerLeave={() => board.current?.hover(null)}
              >
                <div className="in d2">
                  <JobCard job={j} sent={sentOf(j)} isOpened={opened === j.id} now={now} onToggle={() => setOpened(opened === j.id ? null : j.id)} onDetails={(at) => onDetails(j.id, at)} />
                </div>
              </div>,
            ]),
          )}
          {chats
            .flatMap((c) => c.jobs)
            .filter((j) => j.id === opened)
            .flatMap((j) =>
              shownSubs(j).map((s, i) => (
                <div key={`${j.id}/${s.id}`} className="node" data-node={`${j.id}/${s.id}`}>
                  <div className="in" style={{ animationDelay: `${0.36 + (i > 3 ? 0.2 : 0) + (i % 4) * 0.035}s` }}>
                    <SubCard sub={s} />
                  </div>
                </div>
              )),
            )}
        </div>
      </div>
      <div ref={head} className={`head ${isCrowded ? "crowded" : ""}`}>
        <Head data={data} sentOf={sentOf} showsOver={showsOver} onShowOver={onShowOver}>
          {isAway && (
            <button className="btn go" onClick={() => board.current?.showWaiting()}>
              Show me
            </button>
          )}
        </Head>
      </div>
      <div className={`hint ${(isUsed && !older) || !chats.length ? "gone" : ""}`}>{older ? `The newest ${MAX_SUBS} agents. ${older} older ones finished before these.` : "Drag to move around, scroll to zoom, click a card to open it"}</div>
      <div className="zoom">
        <button aria-label="Zoom out" onClick={() => board.current?.zoomBy(0.8)}>
          −
        </button>
        <span ref={percent}>100%</span>
        <button aria-label="Zoom in" onClick={() => board.current?.zoomBy(1.25)}>
          +
        </button>
        <button onClick={home}>Fit</button>
      </div>
    </>
  );
}

function ListView({ data, chats, opened, setOpened, onDetails, sentOf, showsOver, onShowOver, asked, now }: ViewProps) {
  useEffect(() => {
    if (asked) document.querySelector(`[data-job="${CSS.escape(asked)}"]`)?.scrollIntoView({ block: "center" });
  }, [asked]);
  return (
    <main className="page list">
      <div className="top">
        <Head data={data} sentOf={sentOf} showsOver={showsOver} onShowOver={onShowOver} />
      </div>
      {chats.toSorted((a, b) => Number(needsYou(b, sentOf)) - Number(needsYou(a, sentOf))).map((c) => (
        <section key={c.id}>
          <Boss chat={c} sent={sentBy(data, c)} size={44} now={now} />
          {c.jobs.length > 0 && (
            <ul className="branch">
              {c.jobs
                .toSorted((a, b) => Number(isWaiting(b)) - Number(isWaiting(a)) || Number(isAsleep(a)) - Number(isAsleep(b)))
                .map((j) => (
                  <li
                    key={j.id}
                    data-job={j.id}
                    className={isWaiting(j) && !sentOf(j) ? "ask" : isAsleep(j) ? "over" : "live"}
                    onClick={(e) => {
                      if (isControl(e.target)) return;
                      if (j.subs.length) setOpened(opened === j.id ? null : j.id);
                      else onDetails(j.id);
                    }}
                  >
                    <JobCard job={j} sent={sentOf(j)} isOpened={opened === j.id} now={now} isList onToggle={() => setOpened(opened === j.id ? null : j.id)} onDetails={(at) => onDetails(j.id, at)} />
                    {opened === j.id && (
                      <div className="subs">
                        {shownSubs(j).map((s) => (
                          <SubCard key={s.id} sub={s} />
                        ))}
                        {j.subs.length > MAX_SUBS && <p>{j.subs.length - MAX_SUBS} older ones finished before these.</p>}
                      </div>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </section>
      ))}
    </main>
  );
}

function Loading() {
  return (
    <main className="page" aria-label="Loading">
      <div className="top bones">
        <Bone w={220} h={26} />
        <Bone w={300} />
      </div>
      <div className="ghosts">
        <span className="bone round" />
        <div>
          {[304, 244, 244].map((w, i) => (
            <span key={i} className="bone block" style={{ width: w }} />
          ))}
        </div>
      </div>
    </main>
  );
}

export function LivePage({ job: asked }: { job: string | null }) {
  const feed = useFeed("live");
  const { name } = useMe();
  const now = useNow(10_000);
  const sentOf = useSent();
  const isPhone = useIsPhone();
  const [opened, setOpened] = useState<string | null>(null);
  const [details, setDetails] = useState<{ id: string; at: Tab | null } | null>(null);
  const [choice, setChoice] = useState<boolean | null>(null);

  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;

  const all = feed.data.chats.flatMap((c) => c.jobs);
  const showsOver = choice ?? all.every(isOver);
  const chats = visible(feed.data, showsOver, now, asked);
  const shown = chats.flatMap((c) => c.jobs);
  const detail = all.find((j) => j.id === details?.id);
  const props: ViewProps = {
    data: feed.data,
    chats,
    opened: shown.some((j) => j.id === opened) ? opened : null,
    setOpened,
    onDetails: (id, at) => setDetails({ id, at: at ?? null }),
    sentOf,
    showsOver,
    onShowOver: () => setChoice(!showsOver),
    asked: asked && shown.some((j) => j.id === asked) ? asked : null,
    now,
  };
  return (
    <>
      {isPhone ? <ListView {...props} /> : <BoardView {...props} />}
      {!all.length && !chats.length && <Empty title="No jobs right now.">Ask {name} in Claude to do something in one of your projects. The job shows up here by itself.</Empty>}
      {feed.problem && <Problem why={feed.problem} retry={feed.retry} />}
      {detail && <JobSheet job={detail} opensAt={details?.at ?? null} onClose={() => setDetails(null)} />}
    </>
  );
}
