import { useState } from "react";
import type { CodeCopy, ProfileData } from "../../lib/web/types.ts";
import { pushAct, useNow } from "../feed.ts";
import { agoOf, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";

const STALE_MS = 86_400_000;

type Pushing = { state: "idle" } | { state: "asking"; head: string } | { state: "busy" } | { state: "failed"; why: string };

function Row({ label, when, isLate }: { label: string; when: string; isLate: boolean }) {
  return (
    <p className={isLate ? "late" : ""}>
      <i />
      <b>{label}</b>
      <span>{when}</span>
    </p>
  );
}

function Ahead({ code }: { code: Extract<CodeCopy, { state: "ahead" }> }) {
  const { canAct } = useMe();
  const [pushing, setPushing] = useState<Pushing>({ state: "idle" });
  const push = async (head: string) => {
    setPushing({ state: "busy" });
    const result = await pushAct({ head });
    setPushing(result.ok ? { state: "idle" } : { state: "failed", why: result.why });
  };
  if (pushing.state === "asking")
    return (
      <div className="copy asking">
        <span>
          Push {plural(code.commits, "change")} to {code.to}?
        </span>
        <button className="btn small plain" onClick={() => setPushing({ state: "idle" })}>
          Cancel
        </button>
        <button className="btn small main" onClick={() => void push(pushing.head)}>
          Push
        </button>
      </div>
    );
  return (
    <>
      <div className="copy">
        <span>{plural(code.commits, "change")} only on this computer</span>
        {code.canPush && (
          <button className="btn small" disabled={!canAct || pushing.state === "busy"} onClick={() => setPushing({ state: "asking", head: code.head })}>
            {pushing.state === "busy" ? "Pushing" : "Push"}
          </button>
        )}
      </div>
      {pushing.state === "failed" && (
        <p className="why" role="alert">
          {pushing.why}
        </p>
      )}
    </>
  );
}

export function Saved({ saved: { notes, code } }: Pick<ProfileData, "saved">) {
  const now = useNow();
  const { name, folder } = useMe();
  const isOld = (at: number) => now - at > STALE_MS;
  return (
    <section className="git">
      <h2>Saved to git</h2>
      {notes.state === "local" ? (
        <>
          <Row label="Notes and rules" when="Not yet" isLate />
          <div className="copy">
            <span>Only on this computer</span>
            <a className="btn small" href={claudeLink(folder, "Set up a private git repo to back up my notes and rules")}>
              Set up
            </a>
          </div>
        </>
      ) : (
        <>
          <Row label="Notes and rules" when={notes.at ? agoOf(notes.at, now) : "Not yet"} isLate={notes.state === "failed" || isOld(notes.at)} />
          {notes.state === "failed" && (
            <p className="why" title={notes.why}>
              The last try failed. It tries again every hour.
            </p>
          )}
        </>
      )}
      {code.state !== "none" && <Row label={`${name}'s code`} when={agoOf(code.at, now)} isLate={code.state === "ahead" && isOld(code.at)} />}
      {code.state === "ahead" && <Ahead key={code.head} code={code} />}
    </section>
  );
}
