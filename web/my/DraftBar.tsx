import type { ModTab } from "../../lib/web/types.ts";
import { claudeLink, useMe } from "../me.ts";
import { useGo, useGoMy } from "../route.ts";
import { leaveWord, draftAct } from "./doing.ts";
import type { useAsks } from "./useAsks.tsx";
import { pageWords, pickText } from "./words.ts";

const WORDS: Partial<Record<string, string>> = { empty: "Nothing is drawn yet. The drawings show up here by themselves.", drawing: "It is only a drawing until your twin has made it work.", unready: "Your twin has not finished it yet." };

type Draft = NonNullable<ModTab["draft"]>;
type Props = { tab: ModTab; draft: Draft; path: string; isUnready: boolean } & Pick<ReturnType<typeof useAsks>, "ask" | "say">;

export function DraftBar({ tab, draft, path, isUnready, ask, say }: Props) {
  const { canAct, folder, lang } = useMe();
  const go = useGo();
  const goMy = useGoMy();
  const { page, letters, drawn, first, state } = draft;
  const letter = letters.includes(path) ? path : first;
  const title = page.title ?? tab.title.replace(/, draft$/, "");
  const picture = letter === null ? undefined : drawn[letter];
  const isPictures = Object.keys(drawn).length > 0;
  const canUse = state === "ready" && !tab.paused && !isUnready && picture === undefined && (letter !== null || !letters.length);

  const use = async () => {
    const result = await draftAct({ page: tab.name, letter, agreed: null });
    if (result.kind === "done" && result.outcome.state === "failed") return say({ text: result.outcome.why });
    if (result.kind !== "ask") return;
    if ((await ask(result.ask)).state === "done") goMy(page.name);
  };
  const drop = async () => {
    const outcome = await ask({ from: null, face: null, title: "Throw this draft away?", body: page.title === null ? "It was not on a page yet, so nothing of it is left." : `${title} stays as it is.`, quote: null, yes: "Throw it away", then: { kind: "drop-draft", page: tab.name } });
    if (outcome.state !== "done") return;
    leaveWord(page.name, { text: "The draft is gone." });
    if (page.title === null) go("live");
    else goMy(page.name);
  };

  return (
    <div className="draft-bar">
      <p>
        <b>{isPictures ? "Drawings to pick from." : "A draft."}</b> {WORDS[isUnready && state === "ready" ? "unready" : state] ?? (page.title === null ? "Nothing is on your pages yet." : `${title} has not changed.`)}
        {letters.length > 0 && letter === null && ` Press ${letters.map((l) => l.toUpperCase()).join(", ").replace(/, (?=[^,]*$)/, " or ")} to see it on the page.`}
      </p>
      {canAct && (
        <>
          <button className="link quiet" onClick={() => void drop()}>
            Throw away
          </button>
          {picture !== undefined && (
            <a className="btn main" href={claudeLink(folder, pickText(lang, (letter ?? "").toUpperCase(), picture, pageWords({ name: page.name, title })))} onClick={() => say({ text: "Claude has your words. Press send there." })}>
              Pick {letter?.toUpperCase()}
            </a>
          )}
          {canUse && (
            <button className="btn main" onClick={() => void use()}>
              {letter === null ? "Use it" : `Use ${letter.toUpperCase()}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
