import { useState } from "react";
import type { Engine } from "../../lib/web/types.ts";
import { collectorAct, updateAct, useGet, useNow } from "../feed.ts";
import { agoOf } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";

type Doing = { state: "idle" } | { state: "updating" } | { state: "restarting" } | { state: "checking" } | { state: "failed"; why: string };

const REFRESH_MS = 10 * 60_000;
const PANEL = "version";

function chipOf({ version, next, check }: Engine, doing: Doing): { text: string; look: "" | "new" | "late" } {
  if (doing.state === "updating" || doing.state === "restarting") return { text: "Updating", look: "new" };
  if (next) return { text: next.version ? `Update to ${next.version}` : "Update", look: "new" };
  return { text: version, look: check?.failed ? "late" : "" };
}

function statusOf({ version, next, check }: Engine, doing: Doing, name: string, now: number): string {
  if (doing.state === "restarting") return "Starting again. This page comes back by itself.";
  if (doing.state === "updating") return "Getting it and setting up again.";
  if (next?.hold) return `${name}'s code was changed on this computer, so ${name} has to combine the two.`;
  if (next) return `You have ${version}.`;
  if (!check) return "This copy has nowhere to get newer versions from.";
  const last = check.at === null ? null : agoOf(check.at, now).toLowerCase();
  if (check.failed) return last ? `The last check for a newer one failed. It last worked ${last}.` : "The check for a newer one failed.";
  return last ? `The newest one. Checked ${last}.` : "Not checked for a newer one yet.";
}

export function Version() {
  const { name, folder, canAct } = useMe();
  const now = useNow();
  const got = useGet<Engine>("/api/engine", Math.floor(now / REFRESH_MS));
  const [doing, setDoing] = useState<Doing>({ state: "idle" });
  if (got.state !== "ready") return null;
  const engine = got.data;
  const { version, next, check } = engine;
  const chip = chipOf(engine, doing);
  const isBusy = doing.state !== "idle" && doing.state !== "failed";
  const changes = next ? next.changes : engine.changes;

  const update = async () => {
    setDoing({ state: "updating" });
    const result = await updateAct();
    setDoing(result.ok ? { state: "restarting" } : { state: "failed", why: result.why });
  };
  const checkAgain = async () => {
    setDoing({ state: "checking" });
    const result = await collectorAct({ name: "update", act: "retry" });
    setDoing(result.ok ? { state: "idle" } : { state: "failed", why: result.why });
    got.retry();
  };

  return (
    <>
      <button className={`version ${chip.look}`} popoverTarget={PANEL} aria-label={chip.look === "new" ? chip.text : `Version ${version}`}>
        {chip.text}
      </button>
      <section id={PANEL} popover="auto" className="release" aria-label="Version" onToggle={(e) => e.newState === "open" && doing.state === "failed" && setDoing({ state: "idle" })}>
        <h2>{next?.version ? `Version ${next.version} is ready` : next ? "Small fixes are ready" : `Version ${version}`}</h2>
        <p role="status">{statusOf(engine, doing, name, now)}</p>
        {changes.length > 0 && (
          <>
            <h3>{next ? "What you get" : "What changed in it"}</h3>
            <ul>
              {changes.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </>
        )}
        {doing.state === "failed" && (
          <p className="why" role="alert">
            {doing.why}
          </p>
        )}
        {next?.hold ? (
          <a className="btn main" href={claudeLink(folder, `Update twin${next.version ? ` to ${next.version}` : ""} and keep the changes made on this computer`)}>
            Ask {name}
          </a>
        ) : next ? (
          <button className="btn main" disabled={!canAct || isBusy} onClick={() => void update()}>
            {isBusy ? "Updating" : doing.state === "failed" ? "Try again" : "Update"}
          </button>
        ) : (
          check && (check.failed || check.at === null) && (
            <button className="btn" disabled={!canAct || isBusy} onClick={() => void checkAgain()}>
              {isBusy ? "Checking" : "Check again"}
            </button>
          )
        )}
      </section>
    </>
  );
}
