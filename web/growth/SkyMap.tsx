import { type ReactNode, type Ref, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { Lesson } from "../../lib/lessons.ts";
import { plural } from "../format.ts";
import { Face } from "../live/Face.tsx";
import { useMe } from "../me.ts";
import { keep, recall } from "../ui/memory.ts";
import { Badge } from "./Lessons.tsx";
import { createOrbit, type Orbit } from "./orbit.ts";
import { IN, type Inset, OUT, spotsOf } from "./sky.ts";
import type { Vars } from "./Story.tsx";
import { cameBack, daysOf, titleOf } from "./words.ts";

const WIDE: Inset = { left: 28, right: 444, top: 142, bottom: 52, hasNames: true };
const NARROW: Inset = { left: 10, right: 10, top: 10, bottom: 10, hasNames: false };
const NAME_EVERY_MS = 3_400;
const NAME_STEP = 8;

let hasPlayed = false;

function justLearned(lessons: Lesson[]): string | null {
  const known = recall("learned");
  if (known === null) return null;
  const before = new Set(known.split(" "));
  return lessons.find((l) => l.isLearned && !before.has(l.id))?.id ?? null;
}

const remember = (lessons: Lesson[]) => keep("learned", lessons.flatMap((l) => (l.isLearned ? [l.id] : [])).join(" "));

export type SkyHandle = Pick<Orbit, "fly" | "settle">;

type SkyMapProps = { lessons: Lesson[]; opened: string | null; isWide: boolean; isShown: boolean; story: ReactNode; ref?: Ref<SkyHandle>; onOpen(id: string): void; onClose(): void };

export function SkyMap({ lessons, opened, isWide, isShown, story, ref, onOpen, onClose }: SkyMapProps) {
  const { name } = useMe();
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const world = useRef<HTMLDivElement>(null);
  const orbit = useRef<Orbit | null>(null);
  const [hasIntro] = useState(() => !hasPlayed && opened === null && story === null);
  const [moving, setMoving] = useState(() => justLearned(lessons));
  const [hasJoined, setJoined] = useState(false);
  const [pointed, setPointed] = useState<{ id: string; isHeld: boolean } | null>(null);
  const movingId = lessons.some((l) => l.id === moving) ? moving : null;
  const spots = spotsOf(lessons, movingId);
  const byId = new Map(lessons.map((l) => [l.id, l]));
  const isOpen = story !== null;
  const openedLesson = opened === null ? undefined : byId.get(opened);
  const learned = lessons.filter((l) => l.isLearned).length - (movingId ? 1 : 0);

  useLayoutEffect(() => {
    const parts = { root: root.current, canvas: canvas.current, world: world.current };
    if (!parts.root || !parts.canvas || !parts.world) return;
    const made = createOrbit({ root: parts.root, canvas: parts.canvas, world: parts.world }, () => (isWide ? WIDE : NARROW), hasIntro, () => {
      setMoving(null);
      setJoined(true);
    });
    orbit.current = made;
    made.resize();
    hasPlayed = true;
    const watcher = new ResizeObserver(() => made.resize());
    watcher.observe(parts.root);
    return () => {
      watcher.disconnect();
      made.destroy();
    };
  }, [isWide, hasIntro]);

  useLayoutEffect(() => {
    const to = movingId === null ? undefined : spotsOf(lessons, null).get(movingId);
    orbit.current?.sync({
      spots,
      opened: isOpen && isWide ? { id: opened ?? "teach", kind: openedLesson && !openedLesson.isLearned ? "ask" : "live" } : null,
      pointed: pointed?.id ?? null,
      moving: movingId !== null && to && isShown ? { id: movingId, to } : null,
      hasLights: isShown && isWide,
    });
  });

  useEffect(() => {
    if (movingId === null) remember(lessons);
  }, [lessons, movingId]);

  useImperativeHandle(ref, () => ({ fly: (isToList, rowOf) => orbit.current?.fly(isToList, rowOf), settle: () => orbit.current?.settle() }), []);

  const inner = [...spots].flatMap(([id, s]) => (s.ring === "in" ? [id] : []));
  const isIdle = isShown && !isOpen && !pointed?.isHeld && movingId === null && inner.length > 0;
  const ring = inner.join(" ");
  useEffect(() => {
    if (!isIdle || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ids = ring.split(" ");
    let at = 3;
    const timer = setInterval(() => {
      if (document.hidden) return;
      at = (at + NAME_STEP) % ids.length;
      const id = ids[at];
      if (id) setPointed({ id, isHeld: false });
    }, NAME_EVERY_MS);
    return () => clearInterval(timer);
  }, [isIdle, ring]);

  const shownId = isOpen ? null : movingId && hasIntro ? null : (pointed?.id ?? null);
  const tip = shownId === null ? undefined : byId.get(shownId);
  const tipSpot = shownId === null ? undefined : spots.get(shownId);

  return (
    <div ref={root} className="g-root" data-intro={hasIntro ? "yes" : "no"} onScroll={(e) => e.currentTarget.scrollTo(0, 0)} onClick={(e) => e.target instanceof Element && !e.target.closest("[data-dot],[data-story]") && onClose()}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={world} className="g-world">
        <div className="g-halo" />
        <svg className="g-ring" aria-hidden="true">
          <ellipse rx={OUT.x} ry={OUT.y} pathLength="1" />
          {!isWide && <ellipse className="near" rx={IN.x} ry={IN.y} pathLength="1" />}
        </svg>
        {hasJoined && <div className="g-ripple" />}
        <div className={`g-me ${hasJoined ? "hop" : ""}`}>
          <Face who="twin" mood="look" size={138} id="sky" />
        </div>
        {lessons.length > 0 && (
          <>
            <span className="g-name in">
              <b key={learned}>{learned}</b> learned
            </span>
            <span className="g-name out">
              <b key={lessons.length - learned}>{lessons.length - learned}</b> still happening
            </span>
          </>
        )}
        {[...spots].map(([id, spot], i) => {
          const lesson = byId.get(id);
          if (!lesson) return null;
          const isLate = spot.ring === "out";
          const style: Vars = { left: spot.x, top: spot.y, "--fx": `${-spot.x}px`, "--fy": `${-spot.y}px`, "--at": `${isLate ? 0.95 + i * 0.045 : 0.3 + (i % 24) * 0.03}s` };
          return (
            <button
              key={id}
              data-dot={id}
              className={["g-dot", isLate && "late", id === opened && "on", id === shownId && "lit"].filter(Boolean).join(" ")}
              style={style}
              aria-label={`${titleOf(lesson)}. ${lesson.isLearned ? "Learned" : daysOf(lesson)}`}
              onClick={() => (id === opened ? onClose() : onOpen(id))}
              onPointerEnter={(e) => e.pointerType === "mouse" && setPointed({ id, isHeld: true })}
              onPointerLeave={() => setPointed(null)}
              onFocus={(e) => e.currentTarget.matches(":focus-visible") && setPointed({ id, isHeld: true })}
              onBlur={() => setPointed(null)}
            >
              {spot.hasName ? <Badge days={lesson.days} /> : <i />}
            </button>
          );
        })}
        {[...spots].map(([id, spot]) => {
          const lesson = byId.get(id);
          if (!lesson || !spot.hasName) return null;
          return (
            <div key={id} className={`g-tag ${spot.x < 0 ? "l" : "r"}`} style={{ left: spot.x, top: spot.y }} aria-hidden="true">
              <b>{lesson.short}</b>
              <span>{cameBack(lesson) ? "Fixed, then came back" : daysOf(lesson)}</span>
            </div>
          );
        })}
        {tip && tipSpot && (
          <div key={tip.id} className={`g-tip ${tipSpot.y < 0 ? "up" : "down"} ${tipSpot.hasName ? "named" : ""}`} style={{ left: tipSpot.x, top: tipSpot.y }} aria-hidden="true">
            {titleOf(tip)}
            <span>{tip.isLearned ? `Not said again for ${plural(tip.days, "day")}` : daysOf(tip)}</span>
          </div>
        )}
        {isOpen && isWide && (
          <div key={opened ?? "teach"} className="g-story" data-story tabIndex={-1} aria-label={openedLesson ? titleOf(openedLesson) : `What ${name} has not learned yet`} role="region">
            {story}
          </div>
        )}
      </div>
    </div>
  );
}
