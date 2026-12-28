import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ActResult, GrowthData, Soon, Teach, WorkKind } from "../../lib/web/types.ts";
import { fixAct, lessonAct, notesAct, useFeed, useNow } from "../feed.ts";
import { Face } from "../live/Face.tsx";
import { useMe } from "../me.ts";
import { useGo } from "../route.ts";
import { keep, recall } from "../ui/memory.ts";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";
import { useIsWide } from "../ui/wide.ts";
import { Decisions } from "./Decisions.tsx";
import { LessonList } from "./Lessons.tsx";
import { type SideProps, Start, WeekTile } from "./Side.tsx";
import { type SkyHandle, SkyMap } from "./SkyMap.tsx";
import { StoryCard, type StoryProps, TeachCard } from "./Story.tsx";
import { Trend } from "./Trend.tsx";
import { firstJobLine, headline, type Kind, kindIn, kindName, learnedLine, total } from "./words.ts";

const TOLD_MS = 8_000;
const LOW = 0.55;
const MOST_ON_MAP = 4;

const VIEWS = { map: "Map", list: "List", trend: "Trend" } as const;
type ViewName = keyof typeof VIEWS;
const VIEW_NAMES = ["map", "list", "trend"] as const satisfies ViewName[];

function Weakest({ kinds }: { kinds: WorkKind[] }) {
  return (
    <section className="tile">
      <h2>
        Weakest at <span>Right first time</span>
      </h2>
      {kinds.length ? (
        <ul className="weak">
          {kinds.map(({ kind, right, runs }) => (
            <li key={kind} className={right / runs < LOW ? "low" : ""}>
              <Face who="worker" mood={right / runs < LOW ? "quiet" : "look"} size={38} id={kind} motion="calm" isLow />
              <b>{kindName(kind)}</b>
              <span className="track">
                <i style={{ width: `${(100 * right) / runs}%` }} />
              </span>
              <em>
                {right} of {runs}
              </em>
            </li>
          ))}
        </ul>
      ) : (
        <p className="after">No weak spot in the last 30 days.</p>
      )}
    </section>
  );
}

function Top({ data, view }: { data: GrowthData; view: ViewName }) {
  const { name } = useMe();
  const { title, more } = headline(data, name);
  const { count, rest } = learnedLine(data.lessons.filter((l) => l.isLearned).length, data.lessons.length, name);
  if (view === "trend")
    return (
      <div className="top g-top">
        <h1>{title}</h1>
        <p>{more}</p>
      </div>
    );
  return (
    <div className="top g-top">
      <h1>
        <span className="g-count" key={count}>
          {count}
        </span>
        {rest}
      </h1>
      <p>
        {!data.lessons.length
          ? `Correct ${name} in Claude when it gets something wrong. Each thing you teach it shows up here.`
          : view === "map"
            ? `Each dot is one of them. After 14 days without saying it again, it moves in next to ${name}.`
            : "After 14 days without saying it again, it counts as learned."}
      </p>
    </div>
  );
}

function Views({ view, onView }: { view: ViewName; onView(view: ViewName): void }) {
  return (
    <div className="g-view" role="group" aria-label="View">
      {VIEW_NAMES.map((v) => (
        <button key={v} aria-pressed={v === view} onClick={() => onView(v)}>
          {VIEWS[v]}
        </button>
      ))}
    </div>
  );
}

type LayoutProps = { data: GrowthData; view: ViewName; onView(view: ViewName): void; opened: string | null; story: ReactNode; now: number; side: SideProps; onLesson(id: string): void; onClose(): void };

function TrendView({ data, now }: Pick<LayoutProps, "data" | "now">) {
  return (
    <>
      <Trend data={data} now={now} />
      <Weakest kinds={data.weakest} />
    </>
  );
}

function useStoryFocus(isOpen: boolean, opened: string | null, from: ".g-list" | ".g-world" | ".g-narrow") {
  const last = useRef<{ id: string | null } | null>(null);
  useEffect(() => {
    if (isOpen) {
      last.current = { id: opened };
      document.querySelector<HTMLElement>("[data-story]")?.focus({ preventScroll: true });
      return;
    }
    const was = last.current;
    last.current = null;
    if (!was) return;
    const opener = was.id === null ? `[data-do="Teach"]` : `${from} :is([data-dot="${CSS.escape(was.id)}"],[data-lesson="${CSS.escape(was.id)}"])`;
    document.querySelector<HTMLElement>(opener)?.focus({ preventScroll: from !== ".g-narrow" });
  }, [isOpen, opened, from]);
}

function WideView({ data, view, onView, opened, story, now, side, onLesson, onClose }: LayoutProps) {
  const sky = useRef<SkyHandle>(null);
  const list = useRef<HTMLDivElement>(null);
  const was = useRef(view);
  const [isFlying, setFlying] = useState(false);
  const isOpen = story !== null;

  useLayoutEffect(() => {
    const before = was.current;
    was.current = view;
    if (before === view) return;
    if (before === "trend" || view === "trend") return sky.current?.settle();
    sky.current?.fly(view === "list", (id) => list.current?.querySelector(`[data-lesson="${CSS.escape(id)}"] .g-mark`)?.getBoundingClientRect());
    setFlying(true);
    const timer = setTimeout(() => setFlying(false), 640);
    return () => {
      clearTimeout(timer);
      setFlying(false);
    };
  }, [view]);

  useEffect(() => {
    if (!isOpen) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  });

  useStoryFocus(isOpen, opened, view === "list" ? ".g-list" : ".g-world");

  const hint = isOpen ? "Press Esc to go back" : view === "map" ? "Click a dot to see its story" : view === "list" ? "Click a line to see its story" : "";
  return (
    <main className={["g-page", `is-${view}`, isOpen && "is-open", isFlying && "is-morph"].filter(Boolean).join(" ")}>
      <SkyMap ref={sky} lessons={data.lessons} opened={view === "map" ? opened : null} isWide isShown={view === "map"} story={view === "map" ? story : null} onOpen={onLesson} onClose={() => isOpen && onClose()} />
      <Top data={data} view={view} />
      <Views view={view} onView={onView} />
      <div ref={list} className="g-list">
        <LessonList lessons={data.lessons} opened={opened} onOpen={(id) => (id === opened ? onClose() : onLesson(id))} />
      </div>
      {view === "trend" && (
        <div className="g-trend">
          <TrendView data={data} now={now} />
        </div>
      )}
      <div className="g-side" inert={isOpen}>
        <Start {...side} />
        <WeekTile data={data} onDid={side.onDid} />
      </div>
      {isOpen && view !== "map" && (
        <div className="g-panel" key={opened ?? "teach"} data-story tabIndex={-1}>
          {story}
        </div>
      )}
      {isOpen && (
        <button className="btn g-back" onClick={onClose}>
          Close
        </button>
      )}
      {data.lessons.length > 0 && <p className="g-hint">{hint}</p>}
    </main>
  );
}

function NarrowView({ data, view, onView, opened, story, now, side, onLesson, onClose }: LayoutProps) {
  useStoryFocus(story !== null, opened, ".g-narrow");
  if (story)
    return (
      <main className="page growth g-narrow">
        <button className="btn plain back" onClick={onClose}>
          Back
        </button>
        <div data-story tabIndex={-1}>
          {story}
        </div>
      </main>
    );
  return (
    <main className="page growth g-narrow">
      <Top data={data} view={view} />
      <Views view={view} onView={onView} />
      {view === "map" && <SkyMap lessons={data.lessons} opened={null} isWide={false} isShown story={null} onOpen={onLesson} onClose={() => {}} />}
      {view === "trend" && <TrendView data={data} now={now} />}
      <Start {...side} />
      {view === "list" && (
        <div className="g-lessons">
          <LessonList lessons={data.lessons} opened={null} onOpen={onLesson} />
        </div>
      )}
      <WeekTile data={data} onDid={side.onDid} />
    </main>
  );
}

type Told = { id: number; text: string; undo: (() => void) | null };
type Change = { text: string; act(): Promise<ActResult>; undo(): Promise<ActResult> };

function useUndo() {
  const [told, setTold] = useState<Told | null>(null);
  const [isBusy, setBusy] = useState(false);
  const isSending = useRef(false);
  useEffect(() => {
    if (!told) return;
    const t = setTimeout(() => setTold(null), TOLD_MS);
    return () => clearTimeout(t);
  }, [told]);
  const send = async (act: () => Promise<ActResult>, text: string, undo: Told["undo"]) => {
    if (isSending.current) return;
    isSending.current = true;
    setBusy(true);
    const result = await act();
    isSending.current = false;
    setBusy(false);
    setTold({ id: Date.now(), text: result.ok ? text : result.why, undo: result.ok ? undo : null });
  };
  return { told, isBusy, change: ({ text, act, undo }: Change) => void send(act, text, () => void send(undo, "Put back", null)), dismiss: () => setTold(null) };
}

function useChecked(asked: number[]): [number, () => void] {
  const [seen, setSeen] = useState(() => Number(recall("checked") ?? 0));
  const see = () => {
    const newest = Math.max(seen, ...asked);
    keep("checked", `${newest}`);
    setSeen(newest);
  };
  return [asked.filter((at) => at > seen).length, see];
}

function NothingYet({ soon, now }: { soon: Soon; now: number }) {
  const { name } = useMe();
  const { title, more } = firstJobLine(soon.job, name, now);
  return (
    <Empty title={title} note={soon.readsChats ? null : `${name} may not read your chats, so what you correct there is not counted. To change that, tell ${name} in Claude that it may read them.`}>
      {more}
    </Empty>
  );
}

type Shown = { lesson: string | null; isTeach: boolean; did: Kind | null; at: string | null };

function View({ data, lesson, isTeach, did, at }: { data: GrowthData } & Shown) {
  const now = useNow();
  const go = useGo();
  const isWide = useIsWide();
  const { name } = useMe();
  const { told, isBusy, change, dismiss } = useUndo();
  const undoButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (told?.undo) undoButton.current?.focus({ preventScroll: true });
  }, [told]);
  const [picked, setPicked] = useState<ViewName | null>(null);
  const [toCheck, see] = useChecked(data.asked);
  const view = picked ?? (isWide ? "map" : "list");
  const opened = data.lessons.find((l) => l.id === lesson);

  const close = () => go("growth");
  const props: Omit<StoryProps, "lesson"> = {
    fixes: data.fixes,
    now,
    isBusy,
    onSkip: ({ keys }) => change({ text: "Fix skipped", act: () => fixAct({ keys, act: "decline" }), undo: () => fixAct({ keys, act: "restore" }) }),
    onRemove: ({ id, removedAt }) => {
      close();
      change({ text: "Removed. Say it again and it comes back.", act: () => lessonAct({ id, act: "remove" }), undo: () => lessonAct({ id, act: "restore", removedAt }) });
    },
  };
  const removeNote = ({ file }: Teach) =>
    change({ text: "Removed", act: () => notesAct({ changes: [{ file, from: "open", to: "dropped" }] }), undo: () => notesAct({ changes: [{ file, from: "dropped", to: "open" }] }) });
  const story = opened ? <StoryCard {...props} lesson={opened} {...(isWide && view === "map" ? { most: MOST_ON_MAP } : {})} /> : isTeach && data.teach.length ? <TeachCard teach={data.teach} isBusy={isBusy} onRemove={removeNote} /> : null;

  const show = (query: Record<string, string>) => {
    if (view === "trend") setPicked("map");
    go("growth", query);
  };
  const side: SideProps = {
    data,
    toCheck,
    onLesson: (id) => show({ lesson: id }),
    onTeach: () => show({ teach: "all" }),
    onDid: (kind) => {
      if (kind === "check") see();
      go("growth", { did: kind });
    },
  };
  const layout: LayoutProps = {
    data,
    view,
    onView: (next) => {
      if (next === view) return;
      if (story) close();
      setPicked(next);
    },
    opened: opened?.id ?? null,
    story,
    now,
    side,
    onLesson: side.onLesson,
    onClose: close,
  };

  return (
    <>
      {data.soon ? (
        <main className="page growth">
          <NothingYet soon={data.soon} now={now} />
        </main>
      ) : did && total(data.did) ? (
        <main className="page growth">
          <Decisions did={data.did} trust={data.trust} kind={did} at={at} now={now} />
        </main>
      ) : isWide ? (
        <WideView {...layout} />
      ) : (
        <NarrowView {...layout} />
      )}
      {told && (
        <div className="problem told" role="status" key={told.id}>
          <span>{told.text}</span>
          <button className="link" ref={undoButton} disabled={isBusy} onClick={told.undo ?? dismiss}>
            {told.undo ? "Undo" : "OK"}
          </button>
        </div>
      )}
    </>
  );
}

function Loading() {
  return (
    <main className="page growth g-loading" aria-label="Loading">
      <div className="top bones">
        <Bone w={420} h={26} />
        <Bone w={560} />
      </div>
      <div className="g-orbits" aria-hidden="true">
        <span className="bone" />
        <span className="bone" />
        <span className="bone" />
      </div>
      <div className="g-side">
        {[4, 3].map((rows) => (
          <section key={rows} className="tile bones">
            {[52, 80, 66, 74].slice(0, rows).map((w) => (
              <Bone key={w} w={`${w}%`} h={18} />
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}

export function GrowthPage({ lesson, isTeach, did, at }: { lesson: string | null; isTeach: boolean; did: string | null; at: string | null }) {
  const feed = useFeed("growth");
  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;
  return (
    <>
      <View data={feed.data} lesson={lesson} isTeach={isTeach} did={kindIn(did)} at={at} />
      {feed.problem && <Problem why={feed.problem} retry={feed.retry} />}
    </>
  );
}
