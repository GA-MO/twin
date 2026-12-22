import type { Decided, GrowthData, Spoken } from "../../lib/web/types.ts";
import { useGet } from "../feed.ts";
import { claudeLink, useMe } from "../me.ts";
import { useGo } from "../route.ts";
import { Bone, Failed, Problem } from "../ui/States.tsx";
import { useIsWide } from "../ui/wide.ts";
import { approvedOf, changedOf, changePrompt, DEEDS, type Kind, KINDS_DONE, momentOf, total, whenOf } from "./words.ts";

function Words({ title, spoken, isLate = false }: { title: string; spoken: Spoken; isLate?: boolean }) {
  return (
    <section className={isLate ? "words late" : "words"}>
      <h2>{title}</h2>
      <div>
        {spoken.text && <p>{spoken.text}</p>}
        {spoken.list.length > 0 && (
          <ol>
            {spoken.list.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

function Row({ d, kind, now, isOn, onOpen }: { d: Decided; kind: Kind; now: number; isOn: boolean; onOpen(): void }) {
  return (
    <li>
      <button className={`step ${d.changed ? "worse" : ""}`} aria-current={isOn ? "true" : undefined} onClick={onOpen}>
        <i />
        <b>{d.title}</b>
        <em>{momentOf(d.at, now)}</em>
        <span>{[kind === "all" && DEEDS[d.action], d.project, d.changed && "you changed it"].filter(Boolean).join(", ")}</span>
      </button>
    </li>
  );
}

function Sheet({ d, now, onBack }: { d: Decided; now: number; onBack: (() => void) | null }) {
  const { name, folder } = useMe();
  const isBare = !d.asked && !d.reported && !d.said && !d.gates.length;
  return (
    <article className="paper" key={d.id}>
      {onBack && (
        <button className="btn plain back" onClick={onBack}>
          Back
        </button>
      )}
      <header>
        <span>{[d.project, whenOf(d.at, now)].filter(Boolean).join(", ")}</span>
        <div>
          <a className="btn" href={claudeLink(folder, changePrompt(d))}>
            Change this
          </a>
        </div>
      </header>
      <h1>{d.title}</h1>
      {d.asked && <Words title="The worker asked" spoken={d.asked} />}
      {d.reported && <Words title="The worker reported" spoken={d.reported} />}
      {d.said ? <Words title={d.gates.length ? `${name} approved ${approvedOf(d.gates)} and said` : `${name} ${d.action === "dispatch" ? "sent this job" : "answered"}`} spoken={d.said} /> : d.gates.length > 0 && <p className="deed">{`${name} approved ${approvedOf(d.gates)}.`}</p>}
      {d.action === "close" && <p className="deed">{name} closed the job.</p>}
      {isBare && d.action !== "close" && <p className="deed">What was said is no longer on this computer.</p>}
      {d.changed && <Words title={`You changed it ${whenOf(d.changed.at, now)}`} spoken={{ text: d.changed.said, list: [] }} isLate />}
    </article>
  );
}

function LoadingRows() {
  return (
    <div className="steps bones" aria-label="Loading">
      {[72, 58, 80, 64, 70, 54].map((w) => (
        <Bone key={w} w={`${w}%`} h={18} />
      ))}
    </div>
  );
}

export function Decisions({ did, kind, at, now }: Pick<GrowthData, "did"> & { kind: Kind; at: string | null; now: number }) {
  const go = useGo();
  const isWide = useIsWide();
  const { name } = useMe();
  const got = useGet<Decided[]>("/api/decided", total(did));
  if (got.state === "failed") return <Failed why={got.why} retry={got.retry} />;
  const all = got.state === "ready" ? got.data : null;
  const rows = all?.filter((d) => kind === "all" || d.action === kind) ?? [];
  const picked = rows.find((d) => d.id === at);
  const shown = picked ?? (isWide ? rows[0] : undefined);
  const back = (
    <button className={isWide ? "btn" : "btn plain back"} onClick={() => go("growth")}>
      {isWide ? "Back to the trend" : "Back"}
    </button>
  );
  const open = (d: Decided) => go("growth", { did: kind, at: d.id });
  if (!isWide && picked) return <Sheet d={picked} now={now} onBack={() => go("growth", { did: kind })} />;
  return (
    <>
      {!isWide && back}
      <div className="heads">
        <div className="top">
          <h1>
            {name} decided {total(did)} things for you this week.
          </h1>
          <p>{all && changedOf(all)}</p>
        </div>
        {isWide && back}
      </div>
      <div className="tabs" role="group" aria-label="Kind of decision">
        {(["all", ...KINDS_DONE] as const).map((k) => {
          const n = k === "all" ? total(did) : (did.find((d) => d.action === k)?.count ?? 0);
          return (
            <button key={k} aria-pressed={k === kind} disabled={!n} onClick={() => go("growth", { did: k })}>
              {k === "all" ? "All" : DEEDS[k]}
              <i>{n}</i>
            </button>
          );
        })}
      </div>
      <div className="pair">
        {all ? (
          <div className="steps">
            <ul>
              {rows.map((d) => (
                <Row key={d.id} d={d} kind={kind} now={now} isOn={d === shown} onOpen={() => open(d)} />
              ))}
            </ul>
          </div>
        ) : (
          <LoadingRows />
        )}
        {isWide && shown && <Sheet d={shown} now={now} onBack={null} />}
      </div>
      {got.state === "ready" && got.problem && <Problem why={got.problem} retry={got.retry} />}
    </>
  );
}
