import "./tokens.css";
import "./ui/ui.css";
import "./live/live.css";
import "./live/face.css";
import "./live/turning.css";
import "./projects/projects.css";
import "./profile/profile.css";
import "./notes/notes.css";
import "./growth/growth.css";
import "./growth/sky.css";
import "./my/my.css";
import "./add/add.css";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AddPage } from "./add/AddPage.tsx";
import type { Me } from "../lib/web/types.ts";
import { lookAct, onMe, useGet, useNow } from "./feed.ts";
import { clock } from "./format.ts";
import { GrowthPage } from "./growth/GrowthPage.tsx";
import { Face } from "./live/Face.tsx";
import { LivePage } from "./live/LivePage.tsx";
import { type ChooseLook, ChooseLookContext, MeContext, NOBODY } from "./me.ts";
import { ClosedAsks } from "./my/ClosedAsks.tsx";
import { MyPage } from "./my/MyPage.tsx";
import { Nav, TITLES } from "./my/Nav.tsx";
import { NotesPage } from "./notes/NotesPage.tsx";
import { ProfilePage } from "./profile/ProfilePage.tsx";
import { ProjectsPage } from "./projects/ProjectsPage.tsx";
import { type Go, GoContext, type GoMy, GoMyContext, myPath, type Place, placeOf } from "./route.ts";
import { Failed } from "./ui/States.tsx";
import { Version } from "./ui/Version.tsx";

type Route = { place: Place; query: URLSearchParams; go: Go; goMy: GoMy };

function useRoute(): Route {
  const [at, setAt] = useState(() => location.pathname + location.search);
  useEffect(() => {
    const back = () => setAt(location.pathname + location.search);
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const url = new URL(at, location.origin);
  const to = (path: string) => {
    if (path !== location.pathname + location.search) history.pushState(null, "", path);
    setAt(path);
  };
  const go: Go = (page, query = {}) => {
    const search = new URLSearchParams(query).toString();
    scrollTo(0, 0);
    to(`/${page}${search ? `?${search}` : ""}`);
  };
  return { place: placeOf(url.pathname), query: url.searchParams, go, goMy: (name, path) => to(myPath(name, path)) };
}

function Header({ name, isReady, children }: { name: string; isReady: boolean; children: ReactNode }) {
  const now = useNow(1_000);
  return (
    <header className="bar">
      <span className="logo">{isReady && <Face who="twin" mood="look" size={30} id="logo" motion="calm" />}</span>
      <b>{name}</b>
      {children}
      <time>{clock(now)}</time>
    </header>
  );
}

function App() {
  const got = useGet<Me>("/api/me");
  const [fresh, setFresh] = useState<Me | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const saving = useRef<{ open: number; saved: string | null }>({ open: 0, saved: null });
  const now = got.state === "ready" ? { ...(fresh ?? got.data), ...(picked ? { look: picked } : {}) } : null;
  const me = got.state === "ready" && now ? { ...got, data: now } : got;
  const [pointedAt, setPointedAt] = useState<string | null>(null);
  const [isArranging, setArranging] = useState<boolean | null>(null);
  const { place, query, go, goMy } = useRoute();
  const page = "page" in place ? place.page : null;
  const mine = "my" in place ? (now?.mods.tabs.find((t) => t.name === place.my) ?? null) : null;
  const name = now?.name ?? "";
  const title = page ? TITLES[page] : "add" in place ? "Add a widget" : (mine?.title ?? "Page");

  useEffect(() => {
    onMe((next) => {
      setFresh(next);
      if (!saving.current.open) setPicked(next.look);
    });
    return () => onMe(null);
  }, []);

  useEffect(() => {
    document.title = name ? `${title}, ${name}` : title;
  }, [title, name]);

  const chooseLook: ChooseLook = async (look) => {
    const s = saving.current;
    if (!s.open) s.saved = me.state === "ready" ? me.data.look : null;
    s.open++;
    setPicked(look);
    const result = await lookAct({ look });
    s.open--;
    if (result.ok) s.saved = look;
    if (!s.open) setPicked(s.saved);
    return result.ok ? null : result.why;
  };

  const isReady = me.state === "ready";
  const arrangeButton = useRef<HTMLButtonElement>(null);
  const setArrangingFromPage = (isOn: boolean | null) => {
    if (isOn && !isArranging) return setArranging(false);
    if (isArranging && isOn === false && document.activeElement?.tagName === "IFRAME") arrangeButton.current?.focus();
    setArranging(isOn);
  };
  const arranging = { isOn: isArranging, set: setArrangingFromPage };
  const pointing = { isOn: pointedAt !== null && pointedAt === mine?.name, end: () => setPointedAt(null) };
  return (
    <GoContext value={go}>
      <GoMyContext value={goMy}>
        <MeContext value={isReady ? me.data : NOBODY}>
          <Header name={name} isReady={isReady}>
            <Nav place={place} />
            {mine && !mine.paused && isArranging !== null && (
              <button
                ref={arrangeButton}
                className="edit"
                aria-pressed={isArranging}
                onClick={() => {
                  pointing.end();
                  setArranging(!isArranging);
                }}
              >
                Arrange
              </button>
            )}
            {mine && !mine.paused && (
              <button className="edit" disabled={isArranging === true} aria-pressed={pointing.isOn} onClick={() => setPointedAt(pointing.isOn ? null : mine.name)}>
                Edit
              </button>
            )}
            {isReady && <Version />}
          </Header>
          {me.state === "failed" && <Failed why={me.why} retry={me.retry} />}
          {isReady && page === "live" && <LivePage job={query.get("job")} hasDetails={query.has("details")} />}
          {isReady && page === "projects" && <ProjectsPage asked={query.get("project")} />}
          {isReady && page === "notes" && <NotesPage note={query.get("note")} />}
          {isReady && page === "growth" && <GrowthPage lesson={query.get("lesson")} isTeach={query.has("teach")} did={query.get("did")} at={query.get("at")} />}
          {isReady && page === "profile" && (
            <ChooseLookContext value={chooseLook}>
              <ProfilePage read={query.get("read")} />
            </ChooseLookContext>
          )}
          {isReady && "add" in place && <AddPage to={query.get("to")} />}
          {isReady && "my" in place && <MyPage key={place.my} name={place.my} tab={mine} path={place.path} pointing={pointing} arranging={arranging} />}
          <ClosedAsks />
        </MeContext>
      </GoMyContext>
    </GoContext>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
