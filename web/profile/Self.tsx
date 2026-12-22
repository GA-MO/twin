import type { SelfPart } from "../../lib/web/types.ts";
import { useFeed, useGet } from "../feed.ts";
import { claudeLink, useMe } from "../me.ts";
import { useGo } from "../route.ts";
import { Bone, Failed } from "../ui/States.tsx";
import { useIsWide } from "../ui/wide.ts";

function Sheet({ part, onBack }: { part: SelfPart; onBack: (() => void) | null }) {
  const { folder } = useMe();
  return (
    <article className="paper" key={part.title}>
      {onBack && (
        <button className="btn plain back" onClick={onBack}>
          Back
        </button>
      )}
      <header>
        <h1>{part.title}</h1>
        <div>
          <a className="btn" href={claudeLink(folder, `Change how you work, in "${part.title}": `)}>
            Change this
          </a>
        </div>
      </header>
      <div className="prose" dangerouslySetInnerHTML={{ __html: part.html }} />
    </article>
  );
}

export function Self({ read }: { read: string }) {
  const go = useGo();
  const isWide = useIsWide();
  const { name, folder } = useMe();
  useFeed("profile");
  const got = useGet<SelfPart[]>("/api/self");
  if (got.state === "failed") return <Failed why={got.why} retry={got.retry} />;
  const parts = got.state === "ready" ? got.data : null;
  const picked = parts?.find((p) => p.title === read);
  const shown = picked ?? (isWide ? parts?.[0] : undefined);
  const back = (
    <button className={isWide ? "btn" : "btn plain back"} onClick={() => go("profile")}>
      {isWide ? "Back to Profile" : "Back"}
    </button>
  );
  if (!isWide && picked)
    return (
      <main className="page">
        <Sheet part={picked} onBack={() => go("profile", { read: "all" })} />
      </main>
    );
  return (
    <main className="page">
      {!isWide && back}
      <div className="heads">
        <div className="top">
          <h1>Who {name} is</h1>
          <p>{parts?.length === 0 ? `Nothing is written down yet.` : `${name} reads all of this at the start of every chat.`}</p>
        </div>
        {isWide && back}
      </div>
      {parts?.length === 0 ? (
        <a className="btn main begin" href={claudeLink(folder, "Onboard: ask me what you do not know yet")}>
          Let {name} ask me
        </a>
      ) : (
        <div className="pair">
          {parts ? (
            <nav className="steps contents" aria-label={`Parts of who ${name} is`}>
              <ul>
                {parts.map((p) => (
                  <li key={p.title}>
                    <button className="step" aria-current={p === shown ? "true" : undefined} onClick={() => go("profile", { read: p.title })}>
                      <i />
                      <b>{p.title}</b>
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
          ) : (
            <div className="steps bones" aria-label="Loading">
              {[42, 60, 36, 72, 54].map((w) => (
                <Bone key={w} w={`${w}%`} h={18} />
              ))}
            </div>
          )}
          {shown && <Sheet part={shown} onBack={null} />}
        </div>
      )}
    </main>
  );
}
