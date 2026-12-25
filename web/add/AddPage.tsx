import { type KeyboardEvent, type SubmitEvent, useEffect, useRef, useState } from "react";
import type { Idea, ModTab } from "../../lib/web/types.ts";
import { useGet, useNews } from "../feed.ts";
import { Face } from "../live/Face.tsx";
import { claudeLink, useMe } from "../me.ts";
import { examplesIn, ideasText, wishLike, wishText } from "../my/words.ts";
import { useGoMy } from "../route.ts";
import { Bone } from "../ui/States.tsx";

const WISH_MAX = 600;
const TWICE_MS = 2_000;
const NEW = "";

export function AddPage({ to }: { to: string | null }) {
  const { name, folder, lang, mods } = useMe();
  const pages = mods.tabs.filter((t) => !t.draft && (t.hasWidgets || t.name === to));
  const [picked, setPicked] = useState(to);
  const [wish, setWish] = useState("");
  const [said, setSaid] = useState<"sent" | "empty" | null>(null);
  const sentAt = useRef(-Infinity);
  const field = useRef<HTMLTextAreaElement>(null);
  const told = useRef<HTMLParagraphElement>(null);
  const goMy = useGoMy();
  const drawn = mods.tabs.find((t) => t.draft !== null && Object.keys(t.draft.drawn).length > 0);
  useEffect(() => {
    told.current?.scrollIntoView({ block: "nearest" });
  }, [said]);
  const got = useGet<Idea[]>("/api/ideas");
  useNews();
  const page = picked === NEW ? undefined : (pages.find((p) => p.name === picked) ?? pages[0]);
  const hasPages = pages.length > 0;
  const ideas = got.state === "ready" ? got.data : [];

  const take = (words: string) => {
    setWish(words);
    setSaid(null);
    field.current?.focus();
    field.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  };
  const send = (e: SubmitEvent) => {
    e.preventDefault();
    if (!wish.trim()) {
      setSaid("empty");
      return field.current?.focus();
    }
    if (performance.now() - sentAt.current < TWICE_MS) return;
    sentAt.current = performance.now();
    location.href = claudeLink(folder, wishText(lang, wish.trim(), page, hasPages));
    setSaid("sent");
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
        <textarea ref={field} rows={1} maxLength={WISH_MAX} value={wish} autoFocus aria-labelledby="wish" placeholder={wishLike(lang)} onKeyDown={enter} onChange={(e) => {
            setWish(e.target.value);
            setSaid(null);
          }} />
        <button className="btn main">Draw it</button>
      </form>
      {said && (
        <p className="sent" role="status" ref={told}>
          {said === "empty" ? "Write what you want to see first, or press one of the pictures below." : drawn ? "The drawings are here. " : "Claude has your words. Press send there, and come back: the drawings show up here by themselves."}
          {said === "sent" && drawn && (
            <button className="link" onClick={() => goMy(drawn.name)}>
              See them
            </button>
          )}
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
        <a className="link" href={claudeLink(folder, ideasText(lang, page, hasPages))}>
          {ideas.length ? `None of these? Let ${name} think of three` : `Let ${name} think of three`}
        </a>
      </section>
      <section className="examples">
        <h2>It can look like this. Press one to put its words in the box, or ask for a whole page in a style of your own.</h2>
        <div>
          {examplesIn(lang).map(({ picture, wish: words }) => (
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
