import { useState } from "react";
import type { Stage } from "../../lib/stages.ts";
import type { NoteStages } from "../../lib/web/types.ts";
import { sinceOf } from "../format.ts";
import { furthest, saidOfStage } from "./list.ts";

export function StageDots({ stages }: { stages: NoteStages }) {
  const at = furthest(stages);
  return (
    <span className="reached">
      <s aria-hidden>
        {stages.list.map((s) => (
          <u key={s.name} data-state={s.state} />
        ))}
      </s>
      <span>{at ? at.name : "Not landed"}</span>
    </span>
  );
}

const BUILD = { passed: "The build of its latest code passed", failed: "The build of its latest code failed", running: "A build is running there" } as const;

function Facts({ stage, stages, now }: { stage: Stage; stages: NoteStages; now: number }) {
  const isIn = stage.state !== "off";
  const { commits, lost, readAt } = stages;
  return (
    <div className="facts">
      <ul>
        <li className={isIn ? "yes" : ""}>
          {isIn ? "The code is in" : stage.isSkipped ? "The code is further on, but not here" : "The code is not in yet"} <code>{commits.join(", ")}</code>
        </li>
        {lost.length > 0 && (
          <li className="no">
            Not found in this project <code>{lost.join(", ")}</code>
          </li>
        )}
        {stage.build && <li className={stage.build === "passed" ? "yes" : stage.build === "failed" ? "no" : ""}>{BUILD[stage.build]}</li>}
        {isIn && stage.needsCheck && <li className={stage.checked ? "yes" : ""}>{stage.checked ? saidOfStage({ ...stage, build: null }, stages.since, now) : "Nobody has written down a check"}</li>}
      </ul>
      {readAt !== null && <p>Branches last fetched {sinceOf(readAt, now).toLowerCase()}</p>}
    </div>
  );
}

export function StageLine({ stages, now }: { stages: NoteStages; now: number }) {
  const [opened, setOpened] = useState<string | null>(null);
  const stage = stages.list.find((s) => s.name === opened);
  return (
    <section className="route" aria-label="Release stages">
      <ol className="trail">
        {stages.list.map((s) => (
          <li key={s.name} data-state={s.state}>
            <button aria-expanded={s === stage} onClick={() => setOpened(s === stage ? null : s.name)}>
              <i className="tick" aria-hidden />
              <div>
                <b>{s.name}</b>
                <em>{saidOfStage(s, stages.since, now)}</em>
              </div>
            </button>
          </li>
        ))}
      </ol>
      {stage && <Facts stage={stage} stages={stages} now={now} />}
    </section>
  );
}
