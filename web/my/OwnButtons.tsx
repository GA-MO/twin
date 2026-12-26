import type { OwnButton } from "../../lib/buttons.ts";
import { claudeLink, useMe } from "../me.ts";

type At = { on: "project"; project: string } | { on: "note"; note: string; title: string; kind: string; project: string } | { on: "job"; job: string; title: string; state: string; project: string };

const fits = ({ on, only }: OwnButton, at: At) => on === at.on && (!only || only.includes(at.project) || (at.on === "note" && only.includes(at.kind)));

export function OwnButtons({ at, isSmall = false }: { at: At; isSmall?: boolean }) {
  const { folder, mods } = useMe();
  const mine = mods.buttons.filter((b) => fits(b, at));
  if (!mine.length) return null;
  const words: Record<string, string> = { ...at };
  return (
    <div className="own-buttons">
      {mine.map((b, i) => (
        <a key={i} className={isSmall ? "btn small" : "btn"} title="Opens in Claude" href={claudeLink(folder, b.say.replace(/\{(\w+)\}/g, (_, name: string) => words[name] ?? ""))}>
          {b.label}
        </a>
      ))}
    </div>
  );
}
