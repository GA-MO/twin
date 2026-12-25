import { type KeyboardEvent, type SubmitEvent, useRef, useState } from "react";
import type { Idea, ModTab } from "../../lib/web/types.ts";
import { useGet, useNews } from "../feed.ts";
import { Face } from "../live/Face.tsx";
import { claudeLink, useMe } from "../me.ts";
import { Bone } from "../ui/States.tsx";

const WISH_MAX = 600;
const EXAMPLES = [
  { picture: "gold", wish: "The gold price, and what mine is worth" },
  { picture: "air", wish: "When the air is good enough to run" },
  { picture: "servers", wish: "Servers I forgot to stop" },
  { picture: "water", wish: "Glasses of water today" },
] as const;
const NEW = "";

const placeWords = (page: ModTab | undefined, hasPages: boolean) => (page ? `on my page "${page.title.replaceAll('"', "'")}" (profile/pages/${page.name}/)` : hasPages ? "on a new page of my own" : "in the web page");
const wishText = (wish: string, where: string) => `Use the mod skill. I want to see something ${where}. Draw three widgets for it and let me pick one.\n\nWhat I want to see: ${wish}`;
const ideasText = (where: string) => `Use the mod skill. I want a widget ${where} and do not know which. Look at what I have and show me three ideas.`;

export function AddPage({ to }: { to: string | null }) {
  const { name, folder, mods } = useMe();
  const pages = mods.tabs.filter((t) => !t.draft && (t.hasWidgets || t.name === to));
  const [picked, setPicked] = useState(to);
  const [wish, setWish] = useState("");
  const [isSent, setSent] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const got = useGet<Idea[]>("/api/ideas");
  useNews();
  const page = picked === NEW ? undefined : (pages.find((p) => p.name === picked) ?? pages[0]);
  const where = placeWords(page, pages.length > 0);
  const ideas = got.state === "ready" ? got.data : [];

  const take = (words: string) => {
    setWish(words);
    setSent(false);
    field.current?.focus();
    field.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const send = (e: SubmitEvent) => {
    e.preventDefault();
    if (!wish.trim()) return field.current?.focus();
    location.href = claudeLink(folder, wishText(wish.trim(), where));
    setSent(true);
  };
  const enter = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    e.currentTarget.form?.requestSubmit();
  };

  return (
    <main className="add">
      <Face who="twin" mood={wish ? "listen" : "look"} size={112} id="add" />
      <h1 id="wish">What do you want to see?</h1>
      <p>{name} draws three widgets for it. Nothing is added until you pick one.</p>
      <form onSubmit={send}>
        <textarea ref={field} rows={1} maxLength={WISH_MAX} value={wish} autoFocus aria-labelledby="wish" placeholder="The dollar rate, my next trip" onKeyDown={enter} onChange={(e) => {
            setWish(e.target.value);
            setSent(false);
          }} />
        <button className="btn main">Draw it</button>
      </form>
      {isSent && (
        <p className="sent" role="status">
          Claude has your words. Press send there, and the drawings show up here in a tab of their own.
        </p>
      )}
      {pages.length > 0 && (
        <div className="where" role="group" aria-labelledby="where">
          <span id="where">Put it on</span>
          {pages.map((p) => (
            <button key={p.name} className="btn" aria-pressed={p === page} onClick={() => setPicked(p.name)}>
              {p.title}
            </button>
          ))}
          <button className="btn" aria-pressed={!page} onClick={() => setPicked(NEW)}>
            A new page
          </button>
        </div>
      )}
      <section className="ideas">
        <h2>{got.state === "loading" || ideas.length > 0 ? "From what you have" : "No idea yet?"}</h2>
        {got.state === "loading" && [0, 1, 2].map((i) => <Bone key={i} w="100%" h={48} />)}
        {ideas.map(({ text, detail }) => (
          <button key={text} className="idea" onClick={() => take(text)}>
            <span>{text}</span>
            <small>{detail}</small>
          </button>
        ))}
        <a className="link" href={claudeLink(folder, ideasText(where))}>
          {ideas.length ? `None of these? Let ${name} think of three` : `Let ${name} think of three`}
        </a>
      </section>
      <section className="examples">
        <h2>It can look like this. Press one to put its words in the box.</h2>
        <div>
          {EXAMPLES.map(({ picture, wish: words }) => (
            <button key={picture} onClick={() => take(words)}>
              <img src={`/add/${picture}.webp`} alt="" />
              <span>{words}</span>
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
