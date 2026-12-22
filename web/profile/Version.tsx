import { useState } from "react";
import type { Engine } from "../../lib/web/types.ts";
import { updateAct } from "../feed.ts";
import { claudeLink, useMe } from "../me.ts";

type Updating = { state: "idle" } | { state: "busy" } | { state: "restarting" } | { state: "failed"; why: string };

export function Version({ engine: { version, next } }: { engine: Engine }) {
  const { name, folder, canAct } = useMe();
  const [updating, setUpdating] = useState<Updating>({ state: "idle" });
  if (!next && updating.state === "idle") return <p className="version">Version {version}</p>;
  const isBusy = updating.state === "busy" || updating.state === "restarting";
  const update = async () => {
    setUpdating({ state: "busy" });
    const result = await updateAct();
    setUpdating(result.ok ? { state: "restarting" } : { state: "failed", why: result.why });
  };
  return (
    <section className="git fresh">
      <h2>{next?.version ? `Version ${next.version} is ready` : next ? "Small fixes are ready" : `Version ${version}`}</h2>
      {next && next.changes.length > 0 && (
        <ul>
          {next.changes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      )}
      <div className="copy">
        <span role="status">
          {updating.state === "restarting" ? "Starting again. This page comes back by itself." : isBusy ? "Getting it and setting up again" : next?.hold ? `${name}'s code was changed on this computer, so ${name} has to combine the two.` : `You have ${version}`}
        </span>
        {next?.hold ? (
          <a className="btn small" href={claudeLink(folder, `Update twin${next.version ? ` to ${next.version}` : ""} and keep the changes made on this computer`)}>
            Ask {name}
          </a>
        ) : (
          <button className="btn small main" disabled={!canAct || isBusy} onClick={() => void update()}>
            {isBusy ? "Updating" : updating.state === "failed" ? "Try again" : "Update"}
          </button>
        )}
      </div>
      {updating.state === "failed" && (
        <p className="why" role="alert">
          {updating.why}
        </p>
      )}
    </section>
  );
}
