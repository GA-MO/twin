import "./tokens.css";
import "./ui/ui.css";
import "./live/live.css";
import "./live/face.css";
import "./projects/projects.css";
import "./profile/profile.css";
import "./notes/notes.css";
import "./growth/growth.css";
import "./growth/sky.css";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Me, type Page, PAGES } from "../lib/web/types.ts";
import { lookAct, onMe, useGet, useNow } from "./feed.ts";
import { clock } from "./format.ts";
import { GrowthPage } from "./growth/GrowthPage.tsx";
import { Face } from "./live/Face.tsx";
import { LivePage } from "./live/LivePage.tsx";
import { type ChooseLook, ChooseLookContext, MeContext, NOBODY } from "./me.ts";
import { NotesPage } from "./notes/NotesPage.tsx";
import { ProfilePage } from "./profile/ProfilePage.tsx";
import { ProjectsPage } from "./projects/ProjectsPage.tsx";
import { type Go, GoContext } from "./route.ts";
import { Failed } from "./ui/States.tsx";
import { Version } from "./ui/Version.tsx";

const TITLES: Record<Page, string> = { live: "Live", projects: "Projects", notes: "Notes", growth: "Growth", profile: "Profile" };
const pageAt = (path: string): Page => PAGES.find((p) => path === `/${p}`) ?? "live";

function useRoute(): [Page, URLSearchParams, Go] {
  const [at, setAt] = useState(() => location.pathname + location.search);
  useEffect(() => {
    const back = () => setAt(location.pathname + location.search);
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);
  const url = new URL(at, location.origin);
  const go: Go = (page, query = {}) => {
    const search = new URLSearchParams(query).toString();
    const to = `/${page}${search ? `?${search}` : ""}`;
    if (to !== location.pathname + location.search) history.pushState(null, "", to);
    scrollTo(0, 0);
    setAt(to);
  };
  return [pageAt(url.pathname), url.searchParams, go];
}

function Nav({ page, go }: { page: Page; go: Go }) {
  const press = (p: Page) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    go(p);
  };
  return (
    <nav className="nav" aria-label="Pages">
      {PAGES.map((p) => (
        <a key={p} href={`/${p}`} aria-current={p === page ? "page" : undefined} onClick={press(p)}>
          {TITLES[p]}
        </a>
      ))}
    </nav>
  );
}

function Header({ name, isReady, children }: { name: string; isReady: boolean; children: ReactNode }) {
  const now = useNow(1_000);
  return (
    <header className="bar">
      <span className="logo">{isReady && <Face who="twin" mood="look" size={30} id="logo" />}</span>
      <b>{name}</b>
      {children}
      <time>{clock(now)}</time>
    </header>
  );
}

function App() {
  const got = useGet<Me>("/api/me");
  const [picked, setPicked] = useState<string | null>(null);
  const saving = useRef<{ open: number; saved: string | null }>({ open: 0, saved: null });
  const me = got.state === "ready" && picked ? { ...got, data: { ...got.data, look: picked } } : got;
  const [page, query, go] = useRoute();
  const name = me.state === "ready" ? me.data.name : "";

  useEffect(() => {
    onMe((now) => {
      if (!saving.current.open) setPicked(now.look);
    });
    return () => onMe(null);
  }, []);

  useEffect(() => {
    document.title = name ? `${TITLES[page]}, ${name}` : TITLES[page];
  }, [page, name]);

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
  return (
    <GoContext value={go}>
      <MeContext value={isReady ? me.data : NOBODY}>
        <Header name={name} isReady={isReady}>
          <Nav page={page} go={go} />
          {isReady && <Version />}
        </Header>
        {me.state === "failed" && <Failed why={me.why} retry={me.retry} />}
        {isReady && page === "live" && <LivePage job={query.get("job")} />}
        {isReady && page === "projects" && <ProjectsPage />}
        {isReady && page === "notes" && <NotesPage note={query.get("note")} />}
        {isReady && page === "growth" && <GrowthPage lesson={query.get("lesson")} isTeach={query.has("teach")} did={query.get("did")} at={query.get("at")} />}
        {isReady && page === "profile" && (
          <ChooseLookContext value={chooseLook}>
            <ProfilePage read={query.get("read")} />
          </ChooseLookContext>
        )}
      </MeContext>
    </GoContext>
  );
}

createRoot(document.getElementById("app")!).render(<App />);
