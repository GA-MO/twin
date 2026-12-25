import { useEffect, useEffectEvent, useRef, useState } from "react";
import { oneLine } from "../../lib/web/plain.ts";
import { heardFrom, type FrameError, type FrameEvent, type ToFrame } from "../../lib/web/frame-talk.ts";
import type { Outcome } from "../../lib/actions.ts";
import { type ModMessage, type ModTab, type OpenTo, PAGES } from "../../lib/web/types.ts";
import { followNews, isRestarting, LOST, reloadIfNew, useNews } from "../feed.ts";
import { dayName, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { useGo, useGoMy } from "../route.ts";
import { Bone, Problem } from "../ui/States.tsx";
import { breakAct, calmPresses, doAct, forgetPress, isPressedIn, leaveWord, resumeAct, storeAct, takeWord, undoAct } from "./doing.ts";
import { DraftBar } from "./DraftBar.tsx";
import { useAsks } from "./useAsks.tsx";
import { changeText, fixText } from "./words.ts";

const SLOW_MS = 10_000;
const UNHEARD_MS = 1_500;
const UNPRESSED_MS = 250;
const WHY_MAX = 500;
const GATHER_MS = 500;
const DID: Partial<Record<string, string>> = { "note.add": "The note is added.", "note.status": "The note is changed.", "note.step": "The step is changed." };

type Broken = { why: string; since: number | null };

function Fix({ tab, why, look = "btn main", children }: { tab: ModTab; why: string; look?: string; children: string }) {
  const { folder, lang, version } = useMe();
  const text = fixText(lang, tab, oneLine(why, WHY_MAX), version);
  return (
    <a className={look} href={claudeLink(folder, text)}>
      {children}
    </a>
  );
}

function Stopped({ tab, broken, retry }: { tab: ModTab; broken: Broken; retry(): void }) {
  const { canAct } = useMe();
  useNews();
  return (
    <div className="state" role="alert">
      <h2>{tab.title} is paused.</h2>
      <p>{broken.since === null ? "" : `Something in it failed ${sinceWords(broken.since)}. `}Everything else works as before.</p>
      <pre className="err">{broken.why}</pre>
      <div className="row">
        <Fix tab={tab} why={broken.why}>
          Fix in Claude
        </Fix>
        {canAct && (
          <button className="btn" onClick={retry}>
            Try again
          </button>
        )}
      </div>
    </div>
  );
}

function sinceWords(at: number): string {
  const day = dayName(at, Date.now());
  const time = new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return day === "Today" ? `today at ${time}` : day === "Yesterday" ? `yesterday at ${time}` : `on ${day}`;
}

function useModFeed(name: string, events: string[] | null, hear: (message: ModMessage) => void): { problem: string | null; retry(): void } {
  const [problem, setProblem] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const since = useRef<number | null>(null);
  const heard = useRef(new Set<string>());
  const onMessage = useEffectEvent((message: ModMessage) => {
    if ("ok" in message) setProblem(message.ok ? null : message.why);
    else if (message.kind === "from") since.current ??= message.at;
    else if (message.kind === "event") {
      if (heard.current.has(message.event.id)) return;
      heard.current.add(message.event.id);
    }
    hear(message);
  });
  const wanted = events?.toSorted().join("\n") ?? null;

  useEffect(() => {
    if (wanted === null) return;
    let source: EventSource | null = null;
    const open = () => {
      const query = new URLSearchParams(wanted.split("\n").flatMap((e) => (e ? [["when", e]] : [])));
      if (since.current !== null) query.set("since", String(since.current));
      source = new EventSource(`/api/mod/feed/${encodeURIComponent(name)}?${query}`);
      source.onmessage = (e: MessageEvent<string>) => onMessage(JSON.parse(e.data) as ModMessage);
      source.onerror = () => {
        if (!isRestarting()) setProblem(LOST);
      };
      followNews(source);
    };
    const follow = () => {
      if (document.hidden && wanted) return;
      source?.close();
      source = null;
      if (!document.hidden) open();
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      source?.close();
    };
  }, [name, wanted, attempt]);

  return { problem, retry: () => setAttempt((n) => n + 1) };
}

type Write = { value: unknown; ids: number[] };

function useStore(page: string, answer: (id: number, outcome: Outcome) => void): (id: number, key: string, value: unknown) => void {
  const writes = useRef(new Map<string, Write>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const before = useRef<Promise<void>>(Promise.resolve());
  const flush = useEffectEvent((isLeaving: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const batch = [...writes.current];
    writes.current = new Map();
    if (!batch.length) return;
    const body = { page, set: Object.fromEntries(batch.flatMap(([key, w]) => (w.value === undefined ? [] : [[key, w.value]]))), gone: batch.flatMap(([key, w]) => (w.value === undefined ? [key] : [])) };
    const send = async () => {
      const said = await storeAct(body, isLeaving);
      const lost: Outcome = "why" in said && typeof said.why === "string" ? { state: "failed", why: said.why } : { state: "failed", why: LOST };
      const each: Record<string, Outcome> = "state" in said && typeof said.state === "string" ? {} : { ...said };
      for (const [key, { ids }] of batch) for (const id of ids) answer(id, each[key] ?? lost);
    };
    before.current = isLeaving ? send() : before.current.then(send);
  });
  useEffect(() => {
    const leave = () => flush(true);
    addEventListener("pagehide", leave);
    return () => {
      removeEventListener("pagehide", leave);
      flush(true);
    };
  }, []);
  return (id, key, value) => {
    writes.current.set(key, { value, ids: [...(writes.current.get(key)?.ids ?? []), id] });
    timer.current ??= setTimeout(() => flush(false), GATHER_MS);
  };
}

export type Pointing = { isOn: boolean; end(): void };
export type Arranging = { isOn: boolean | null; set(isOn: boolean | null): void };

const isUnclaimed = () => document.activeElement === null || document.activeElement === document.body || document.activeElement.closest(".nav") !== null;

function Frame({ tab, path, pointing, arranging, onBroken, onUnready }: { tab: ModTab; path: string; pointing: Pointing; arranging: Arranging; onBroken(why: string, isLost: boolean): void; onUnready(): void }) {
  const { mods, folder, lang } = useMe();
  const go = useGo();
  const goMy = useGoMy();
  const { ask, say: sayBar, bars, dialog } = useAsks();
  const frame = useRef<HTMLIFrameElement>(null);
  const [src] = useState(() => `${mods.at}${encodeURIComponent(tab.name)}/`);
  const [first] = useState(path);
  const [events, setEvents] = useState<string[] | null>(null);
  const [data, setData] = useState<Record<string, unknown> | null>(null);
  const [isLoaded, setLoaded] = useState(false);
  const [isSlow, setSlow] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const framePath = useRef(path);
  const early = useRef<FrameEvent[]>([]);
  const isTold = useRef(false);

  const say = (message: ToFrame) => frame.current?.contentWindow?.postMessage(message, "*");
  const endPointing = () => {
    forgetPress();
    pointing.end();
  };
  const change = (picked: { words: string; place: string } | null) => {
    endPointing();
    location.href = claudeLink(folder, changeText(lang, tab, pointedAt(picked)));
    sayBar({ text: "Claude has your words. Write what you want there, and press send." });
  };
  const keep = useStore(tab.name, (id, outcome) => say({ twin: "answer", id, outcome }));
  const wrong = ({ why, where, isFatal, isLost = false }: FrameError) => {
    const words = where ? `${why.slice(0, WHY_MAX - where.length - 3)} (${where})` : why;
    if (isFatal) onBroken(words, isLost);
    else setNotice(words);
  };

  const { problem, retry } = useModFeed(tab.name, events, (message) => {
    if ("ok" in message) {
      if (message.ok) setData(message.data);
    } else if (message.kind === "notice") setNotice(message.why);
    else if (message.kind === "store") say({ twin: "store", set: message.set, gone: message.gone, isAll: message.isAll });
    else if (message.kind === "event") {
      if (isLoaded) say({ twin: "event", event: message.event });
      else early.current.push(message.event);
    }
  });

  const openPlace = (to: OpenTo): Outcome => {
    calmPresses();
    if ("job" in to) go("live", { job: to.job });
    else if ("note" in to) go("notes", { note: to.note });
    else if ("project" in to) go("projects");
    else {
      const own = PAGES.find((p) => p === to.page);
      if (mods.tabs.some((t) => t.name === to.page)) goMy(to.page, to.path);
      else if (own) go(own);
      else return { state: "failed", why: `There is no page named ${to.page}.` };
    }
    return { state: "done" };
  };

  const undone = async (id: string) => {
    const outcome = await undoAct(id);
    if (outcome.state === "failed") sayBar({ text: outcome.why });
  };

  const act = async (action: string, input: unknown): Promise<Outcome> => {
    const isPressed = !pointing.isOn && frame.current !== null && isPressedIn(frame.current);
    const result = await doAct({ page: tab.name, action, input, isPressed, isConfirmed: false });
    if (result.kind === "ask") return ask(result.ask);
    if (result.kind === "open") return openPlace(result.to);
    if (result.kind === "toast") {
      sayBar({ text: result.text });
      return { state: "done" };
    }
    const { outcome, undo } = result;
    if (result.isRefused && outcome.state === "failed") setNotice(outcome.why);
    if (undo) sayBar({ text: DID[undo.action] ?? "Done.", label: "Undo", press: () => void undone(undo.id) });
    return outcome;
  };

  const onMessage = useEffectEvent((e: MessageEvent<unknown>) => {
    if (e.source !== frame.current?.contentWindow) return;
    const message = heardFrom(e.data);
    if (message?.twin === "ready") setEvents((now) => now ?? []);
    else if (message?.twin === "loaded") {
      setLoaded(true);
      for (const event of early.current.splice(0)) say({ twin: "event", event });
    } else if (message?.twin === "when") setEvents(message.events);
    else if (message?.twin === "do") {
      const { id, action, input } = message;
      void act(action, input).then((outcome) => say({ twin: "answer", id, outcome }));
    } else if (message?.twin === "keep") {
      keep(message.id, message.key, message.value);
      if (!tab.draft?.page.title || isTold.current || !frame.current || !isPressedIn(frame.current)) return;
      isTold.current = true;
      sayBar({ text: `This is the draft. ${tab.draft.page.title} keeps what it has.` });
    } else if (message?.twin === "picked") {
      if (pointing.isOn) change(message);
    } else if (message?.twin === "unpointed") endPointing();
    else if (message?.twin === "arranging") arranging.set(message.isOn);
    else if (message?.twin === "unready") onUnready();
    else if (message?.twin === "add") {
      if (!pointing.isOn && frame.current && isPressedIn(frame.current)) {
        calmPresses();
        go("add", { to: tab.name });
      }
    } else if (message?.twin === "error") wrong(message);
    else if (message?.twin === "path") {
      framePath.current = message.path;
      goMy(tab.name, message.path);
    }
  });

  useEffect(() => {
    addEventListener("message", onMessage);
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => {
      removeEventListener("message", onMessage);
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    if (!isLoaded) return;
    const take = () => {
      if (!isUnclaimed()) return clearInterval(t);
      if (navigator.userActivation.isActive) return;
      clearInterval(t);
      frame.current?.focus({ preventScroll: true });
    };
    const t = setInterval(take, UNPRESSED_MS);
    return () => clearInterval(t);
  }, [isLoaded]);

  useEffect(() => {
    if (events !== null) return;
    const t = setInterval(() => void reloadIfNew(), UNHEARD_MS);
    return () => clearInterval(t);
  }, [events === null]);

  useEffect(() => {
    if (data && events) say({ twin: "data", data });
  }, [data, events === null]);

  useEffect(() => {
    if (path === framePath.current) return;
    framePath.current = path;
    say({ twin: "path", path });
  }, [path]);

  useEffect(() => {
    if (!isLoaded) return;
    say({ twin: "point", isOn: pointing.isOn });
    if (!pointing.isOn) return;
    const stop = (e: KeyboardEvent) => e.key === "Escape" && pointing.end();
    addEventListener("keydown", stop);
    return () => removeEventListener("keydown", stop);
  }, [pointing.isOn, isLoaded]);

  useEffect(() => {
    if (arranging.isOn === null) return;
    if (arranging.isOn) {
      frame.current?.focus();
      forgetPress();
    }
    say({ twin: "arrange", isOn: arranging.isOn });
  }, [arranging.isOn]);

  useEffect(
    () => () => {
      pointing.end();
      arranging.set(null);
    },
    [],
  );

  const isShown = isLoaded && (data !== null || problem !== null);
  return (
    <>
      <iframe ref={frame} title={tab.title} src={src} name={first} sandbox="allow-scripts" />
      <div className={isShown ? "cover gone" : "cover"} aria-hidden={isShown}>
        {isSlow && !isShown ? (
          <div className="state" role="alert">
            <h2>{tab.title} is still loading.</h2>
            <p>It did not finish in {plural(SLOW_MS / 1000, "second")}. Something in it may never end.</p>
            <div className="row">
              <Fix tab={tab} why="it never finished loading">
                Fix in Claude
              </Fix>
            </div>
          </div>
        ) : (
          <>
            <Bone w={220} h={26} />
            <div className="cards">
              {[0, 1, 2].map((i) => (
                <Bone key={i} w="100%" h={150} />
              ))}
            </div>
          </>
        )}
      </div>
      <div className="notices">
        {pointing.isOn && <PointBar pickAll={() => change(null)} end={pointing.end} />}
        {bars}
      </div>
      {dialog}
      {problem ? <Problem why={problem} retry={retry} /> : notice && <Notice tab={tab} why={notice} close={() => setNotice(null)} />}
    </>
  );
}

const PICKED_MAX = 200;
const PLACE_PART = /^[a-z][a-z0-9-]{0,39}(#[\w-]{1,40}|(\.[\w-]{1,40}){1,2})?(:nth-of-type\(\d{1,4}\))?$/;

function pointedAt(picked: { words: string; place: string } | null) {
  const place = picked?.place.split(" > ").filter((part) => PLACE_PART.test(part)).join(" > ") ?? "";
  return { words: oneLine(picked?.words ?? "", PICKED_MAX), place };
}

function PointBar({ pickAll, end }: { pickAll(): void; end(): void }) {
  const isTouch = matchMedia("(hover:none)").matches;
  return (
    <div className="bar-line point" role="status">
      <span>{isTouch ? "Tap what to change, then tap it again." : "Press what you want to change."}</span>
      <button className="link" onClick={pickAll}>
        The whole page
      </button>
      <button className="link quiet" onClick={end}>
        Cancel
      </button>
    </div>
  );
}

function Notice({ tab, why, close }: { tab: ModTab; why: string; close(): void }) {
  return (
    <div className="problem" role="alert">
      <span>{why}</span>
      <Fix tab={tab} why={why} look="link">
        Fix
      </Fix>
      <button className="link" onClick={close}>
        Hide
      </button>
    </div>
  );
}

const DRAFT = "draft-";
const USED_MS = 1_200;

function Missing({ name }: { name: string }) {
  const { tabs } = useMe().mods;
  const goMy = useGoMy();
  const page = name.startsWith(DRAFT) ? tabs.find((t) => t.name === name.slice(DRAFT.length)) : undefined;
  useNews();
  useEffect(() => {
    if (!page) return;
    const go = () => {
      leaveWord(page.name, { text: "The draft is finished. This is your page." });
      goMy(page.name);
    };
    const t = setTimeout(go, USED_MS);
    return () => clearTimeout(t);
  }, [page?.name]);
  if (page) return null;
  if (name.startsWith(DRAFT))
    return (
      <main className="my">
        <div className="state">
          <h2>This draft is gone.</h2>
          <p>It was thrown away, or it was used on a page that is no longer there.</p>
        </div>
      </main>
    );
  return (
    <main className="my">
      <div className="state">
        <h2>This page is not here any more.</h2>
        <p>It was deleted, or given another name. Say so in the chat, and your twin can bring it back.</p>
      </div>
    </main>
  );
}

const AGAIN_MS = 800;

export function MyPage({ name, tab, path, pointing, arranging }: { name: string; tab: ModTab | null; path: string; pointing: Pointing; arranging: Arranging }) {
  const [unready, setUnready] = useState<string | null>(null);
  const [broken, setBroken] = useState<{ stamp: string; why: string } | null>(null);
  const [round, setRound] = useState(0);
  const again = useRef<{ stamp: string; timer: ReturnType<typeof setTimeout> | null }>({ stamp: "", timer: null });
  const { canAct, mods: { at } } = useMe();
  const { ask, say, bars, dialog } = useAsks();
  const goMy = useGoMy();
  useEffect(() => {
    const word = takeWord(name);
    if (!word) return;
    const { text, undo } = word;
    const back = async ({ id, backTo }: NonNullable<typeof undo>) => {
      const outcome = await undoAct(id);
      if (outcome.state === "failed") return say({ text: outcome.why });
      if (backTo) {
        leaveWord(backTo, { text: "It is a draft again." });
        return goMy(backTo);
      }
      say({ text: "The page is as it was before." });
    };
    say(undo ? { text, label: "Undo", press: () => void back(undo) } : { text });
  }, []);
  useEffect(() => () => clearTimeout(again.current.timer ?? undefined), []);
  if (!tab) return <Missing name={name} />;
  const stopped = (why: string, isLost: boolean) => {
    if (again.current.timer) return;
    if (isLost && again.current.stamp !== tab.stamp) {
      const next = () => {
        again.current.timer = null;
        setRound((n) => n + 1);
      };
      again.current = { stamp: tab.stamp, timer: setTimeout(next, AGAIN_MS) };
      return;
    }
    setBroken({ stamp: tab.stamp, why });
    if (canAct) void breakAct(tab.name, tab.stamp, why);
  };
  const retry = async () => {
    await resumeAct(tab.name);
    setBroken(null);
    setRound((n) => n + 1);
  };
  const here = broken?.stamp === tab.stamp ? broken : null;
  const stop: Broken | null = tab.paused ? { why: tab.paused.why, since: tab.paused.since } : here && { why: here.why, since: null };
  return (
    <main className="my">
      {tab.draft && <DraftBar tab={tab} draft={tab.draft} path={path} isUnready={unready === tab.stamp} ask={ask} say={say} />}
      {stop ? (
        <Stopped tab={tab} broken={stop} retry={() => void retry()} />
      ) : (
        <Frame key={`${tab.stamp} ${round} ${at}`} tab={tab} path={path} pointing={pointing} arranging={arranging} onBroken={stopped} onUnready={() => setUnready(tab.stamp)} />
      )}
      <div className="notices">{bars}</div>
      {dialog}
    </main>
  );
}
