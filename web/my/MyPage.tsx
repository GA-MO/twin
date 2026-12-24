import { useEffect, useEffectEvent, useRef, useState } from "react";
import { heardFrom, type FrameError, type FrameEvent, type ToFrame } from "../../lib/web/frame-talk.ts";
import type { Outcome } from "../../lib/actions.ts";
import { type ModMessage, type ModTab, type OpenTo, PAGES } from "../../lib/web/types.ts";
import { followNews, isRestarting, LOST } from "../feed.ts";
import { dayName, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { type GoMy, useGo } from "../route.ts";
import { Bone, Problem } from "../ui/States.tsx";
import { doAct, isPressedIn, undoAct } from "./doing.ts";
import { useAsks } from "./useAsks.tsx";

const SLOW_MS = 10_000;
const DID: Partial<Record<string, string>> = { "note.add": "The note is added.", "note.status": "The note is changed.", "note.step": "The step is changed." };

type Broken = { why: string; since: number | null };

const fixText = (tab: ModTab, why: string) => `Fix my page "${tab.title}" in ${tab.paused?.file ?? `profile/pages/${tab.name}/page.ts`}. It stopped with: ${why}`;

function Stopped({ tab, broken, retry }: { tab: ModTab; broken: Broken; retry: (() => void) | null }) {
  const { folder } = useMe();
  return (
    <div className="state" role="alert">
      <h2>{tab.title} is paused.</h2>
      <p>{broken.since === null ? "Everything else works as before." : `Something in it failed ${sinceWords(broken.since)}. Everything else works as before.`}</p>
      <pre className="err">{broken.why}</pre>
      <div className="row">
        <a className="btn main" href={claudeLink(folder, fixText(tab, broken.why))}>
          Fix in Claude
        </a>
        {retry && (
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

function Frame({ tab, path, goMy, onBroken }: { tab: ModTab; path: string; goMy: GoMy; onBroken(why: string): void }) {
  const { mods } = useMe();
  const go = useGo();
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

  const say = (message: ToFrame) => frame.current?.contentWindow?.postMessage(message, "*");
  const wrong = ({ why, where, isFatal }: FrameError) => {
    const words = where ? `${why} (${where})` : why;
    if (isFatal) onBroken(words);
    else setNotice(words);
  };

  const { problem, retry } = useModFeed(tab.name, events, (message) => {
    if ("ok" in message) {
      if (message.ok) setData(message.data);
    } else if (message.kind === "notice") setNotice(message.why);
    else if (message.kind === "event") {
      if (isLoaded) say({ twin: "event", event: message.event });
      else early.current.push(message.event);
    }
  });

  const openPlace = (to: OpenTo): Outcome => {
    if ("job" in to) go("live", { job: to.job });
    else if ("note" in to) go("notes", { note: to.note });
    else if ("project" in to) go("projects");
    else {
      const own = PAGES.find((p) => p === to.page);
      if (own) go(own);
      else if (mods.tabs.some((t) => t.name === to.page)) goMy(to.page, to.path);
      else return { state: "failed", why: `There is no page named ${to.page}.` };
    }
    return { state: "done" };
  };

  const undone = async (id: string) => {
    const outcome = await undoAct(id);
    if (outcome.state === "failed") sayBar({ text: outcome.why });
  };

  const act = async (action: string, input: unknown): Promise<Outcome> => {
    const isPressed = frame.current !== null && isPressedIn(frame.current);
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
    if (data && events) say({ twin: "data", data });
  }, [data, events === null]);

  useEffect(() => {
    if (path === framePath.current) return;
    framePath.current = path;
    say({ twin: "path", path });
  }, [path]);

  const isShown = isLoaded && (data !== null || problem !== null);
  return (
    <>
      <iframe ref={frame} title={tab.title} src={src} name={first} sandbox="allow-scripts" />
      <div className={isShown ? "cover gone" : "cover"} aria-hidden={isShown}>
        {isSlow && !isShown ? (
          <div className="state" role="alert">
            <h2>{tab.title} is still loading.</h2>
            <p>It did not finish in {plural(SLOW_MS / 1000, "second")}. Something in it may never end.</p>
            <Ways tab={tab} why="it never finished loading" />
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
      <div className="bars">{bars}</div>
      {dialog}
      {problem ? <Problem why={problem} retry={retry} /> : notice && <Notice tab={tab} why={notice} close={() => setNotice(null)} />}
    </>
  );
}

function Ways({ tab, why }: { tab: ModTab; why: string }) {
  const { folder } = useMe();
  return (
    <div className="row">
      <a className="btn main" href={claudeLink(folder, fixText(tab, why))}>
        Fix in Claude
      </a>
    </div>
  );
}

function Notice({ tab, why, close }: { tab: ModTab; why: string; close(): void }) {
  const { folder } = useMe();
  return (
    <div className="problem" role="alert">
      <span>{why}</span>
      <a className="link" href={claudeLink(folder, fixText(tab, why))}>
        Fix
      </a>
      <button className="link" onClick={close}>
        Hide
      </button>
    </div>
  );
}

export function MyPage({ name, tab, path, goMy }: { name: string; tab: ModTab | null; path: string; goMy: GoMy }) {
  const [broken, setBroken] = useState<{ stamp: string; why: string } | null>(null);
  const [round, setRound] = useState(0);
  if (!tab)
    return (
      <main className="my">
        <div className="state">
          <h2>There is no page named {name}.</h2>
          <p>Its folder is gone, or it was given another name.</p>
        </div>
      </main>
    );
  const here = broken?.stamp === tab.stamp ? broken : null;
  const stop: Broken | null = tab.paused ? { why: tab.paused.why, since: tab.paused.since } : here && { why: here.why, since: null };
  return (
    <main className="my">
      {stop ? (
        <Stopped tab={tab} broken={stop} retry={tab.paused ? null : () => (setBroken(null), setRound(round + 1))} />
      ) : (
        <Frame key={`${tab.stamp} ${round}`} tab={tab} path={path} goMy={goMy} onBroken={(why) => setBroken({ stamp: tab.stamp, why })} />
      )}
    </main>
  );
}
