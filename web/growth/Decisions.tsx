import type { Decided, GrowthData } from "../../lib/web/types.ts";
import { useGet } from "../feed.ts";
import { claudeLink, useMe } from "../me.ts";
import { plural } from "../format.ts";
import { useGo } from "../route.ts";
import { Bone, Failed, Problem } from "../ui/States.tsx";
import { Bubble } from "../ui/Bubble.tsx";
import { useIsWide } from "../ui/wide.ts";
import { type Vars } from "./Story.tsx";
import { approvedOf, changedOf, changePrompt, DEEDS, isKind, type Kind, KINDS_DONE, momentOf, total, whenOf } from "./words.ts";

const LATE_ROWS = 12;

function Row({ d, at, kind, now, isOn, onOpen }: { d: Decided; at: number; kind: Kind; now: number; isOn: boolean; onOpen(): void }) {
  const style: Vars = { "--i": at };
  return (
    <li className={at < LATE_ROWS ? "g-late" : ""} style={style}>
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
      {d.asked && <Bubble from="worker" title="The worker asked" said={d.asked} isWhole />}
      {d.reported && <Bubble from="worker" title="The worker reported" said={d.reported} isWhole />}
      {d.said ? <Bubble from="twin" title={d.gates.length ? `${name} approved ${approvedOf(d.gates)} and said` : `${name} ${d.action === "dispatch" ? "sent this job" : "answered"}`} said={d.said} isWhole /> : d.gates.length > 0 && <Bubble from="twin" said={`${name} approved ${approvedOf(d.gates)}.`} />}
      {d.action === "close" && <Bubble from="twin" said={`${name} closed the job.`} />}
      {isBare && d.action !== "close" && <p className="deed">What was said is no longer on this computer.</p>}
      {d.changed && <Bubble from="you" title={`You changed it ${whenOf(d.changed.at, now)}`} said={d.changed.said} isWhole isLate />}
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

export function Decisions({ did, trust, kind, at, now }: Pick<GrowthData, "did" | "trust"> & { kind: Kind; at: string | null; now: number }) {
  const go = useGo();
  const isWide = useIsWide();
  const { name } = useMe();
  const got = useGet<Decided[]>("/api/decided", total(did));
  if (got.state === "failed") return <Failed why={got.why} retry={got.retry} />;
  const all = got.state === "ready" ? got.data : null;
  const rows = all?.filter((d) => isKind(d, kind)) ?? [];
  const picked = rows.find((d) => d.id === at);
  const shown = picked ?? (isWide ? rows[0] : undefined);
  const back = (
    <button className={isWide ? "btn" : "btn plain back"} onClick={() => go("growth")}>
      Back
    </button>
  );
  const open = (d: Decided) => go("growth", { did: kind, at: d.id });
  if (!isWide && picked) return <Sheet d={picked} now={now} onBack={() => go("growth", { did: kind })} />;
  return (
    <>
      {!isWide && back}
      <div className="heads">
        <div className="top">
          {kind === "check" ? (
            <>
              <h1>
                {name} answered {all ? plural(rows.length, "question") : "questions"} this week.
              </h1>
              <p>A worker asked, and {name} answered for you.</p>
            </>
          ) : (
            <>
              <h1>
                {name} decided {plural(total(did), "thing")} for you this week.
              </h1>
              <p>
                {all && changedOf(all)} {all && trust.made > 0 && `In 30 days, ${trust.changed || "none"} of ${trust.made}.`}
              </p>
            </>
          )}
        </div>
        {isWide && back}
      </div>
      {kind !== "check" && (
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
      )}
      <div className="pair">
        {all ? (
          <div className="steps">
            <ul key={kind}>
              {rows.map((d, i) => (
                <Row key={d.id} d={d} at={i} kind={kind} now={now} isOn={d === shown} onOpen={() => open(d)} />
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
