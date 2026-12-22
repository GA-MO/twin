import { useEffect, useState } from "react";
import type { Fix, GrowthData, Round, WorkKind } from "../../lib/web/types.ts";
import { fixAct, useFeed, useNow } from "../feed.ts";
import { dayName, localDay, plural } from "../format.ts";
import { Face } from "../live/Face.tsx";
import { claudeLink, useMe } from "../me.ts";
import { useGo } from "../route.ts";
import { Bone, Empty, Failed, Problem } from "../ui/States.tsx";
import { useIsWide } from "../ui/wide.ts";
import { Decisions } from "./Decisions.tsx";
import { Spark, Trend } from "./Trend.tsx";
import { covers, DID, headline, improvePrompt, type Kind, kindIn, kindName, reachOf, resultOf, share, total } from "./words.ts";

const TOLD_MS = 8_000;
const NEXT = 3;
const LOW = 0.55;
const idOf = (fix: Fix) => fix.keys[0] ?? "";

const ORDER = ["close", "approve", "answer", "dispatch"] as const;

function FixButton({ fix, isMain }: { fix: Fix; isMain: boolean }) {
  const { folder } = useMe();
  return (
    <a className={`btn ${isMain ? "main" : ""}`} href={claudeLink(folder, improvePrompt(fix.title))}>
      Fix this
    </a>
  );
}

function Did({ did, trust }: Pick<GrowthData, "did" | "trust">) {
  const go = useGo();
  const count = new Map(did.map((d) => [d.action, d.count]));
  const all = total(did);
  return (
    <section className="tile">
      <h2>
        Did for you this week
        {all > 0 && (
          <button className="link" onClick={() => go("growth", { did: "all" })}>
            See all {all}
          </button>
        )}
      </h2>
      <div className="four">
        {ORDER.map((action) => {
          const n = count.get(action) ?? 0;
          return (
            <button key={action} disabled={!n} onClick={() => go("growth", { did: action })}>
              <b>{n}</b>
              <span>{DID[action][n === 1 ? 0 : 1]}</span>
            </button>
          );
        })}
      </div>
      {trust.made > 0 && (
        <p className="after">
          You changed {trust.changed || "none"} of {trust.made} in 30 days.
        </p>
      )}
    </section>
  );
}

function Weakest({ kinds }: { kinds: WorkKind[] }) {
  return (
    <section className="tile">
      <h2>
        Weakest at <span>Right first time</span>
      </h2>
      {kinds.length ? (
        <ul className="weak">
          {kinds.map(({ kind, right, runs }) => (
            <li key={kind} className={right / runs < LOW ? "low" : ""}>
              <Face who="worker" mood={right / runs < LOW ? "quiet" : "look"} size={38} id={kind} isLow />
              <b>{kindName(kind)}</b>
              <span className="track">
                <i style={{ width: `${(100 * right) / runs}%` }} />
              </span>
              <em>
                {right} of {runs}
              </em>
            </li>
          ))}
        </ul>
      ) : (
        <p className="after">No weak spot in the last 30 days.</p>
      )}
    </section>
  );
}

function Next({ fixes }: { fixes: Fix[] }) {
  const go = useGo();
  const { name } = useMe();
  return (
    <section className="tile">
      <h2>
        Fix next {fixes.length > 0 && <span>{fixes.length} drafted</span>}
      </h2>
      {fixes.length ? (
        <ul className="fixes">
          {fixes.slice(0, NEXT).map((fix, i) => (
            <li key={idOf(fix)}>
              <button onClick={() => go("growth", { fix: idOf(fix) })}>
                <span>{fix.title}</span>
              </button>
              <FixButton fix={fix} isMain={i === 0} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="after">Nothing right now. When {name} makes the same mistake twice, it drafts a fix here.</p>
      )}
    </section>
  );
}

function Overview({ data, now }: { data: GrowthData; now: number }) {
  const { name } = useMe();
  const { title, more } = headline(data, name);
  return (
    <>
      <div className="top">
        <h1>{title}</h1>
        <p>{more}</p>
      </div>
      <Trend data={data} now={now} />
      <div className="tiles">
        <Did did={data.did} trust={data.trust} />
        <Weakest kinds={data.weakest} />
        <Next fixes={data.fixes} />
      </div>
    </>
  );
}

function FixRow({ fix, isOn }: { fix: Fix; isOn: boolean }) {
  const go = useGo();
  return (
    <li>
      <button className="step" aria-current={isOn ? "true" : undefined} onClick={() => go("growth", { fix: idOf(fix) })}>
        <i />
        <b>{fix.title}</b>
        <em>{plural(fix.keys.length, "time")}</em>
        <span>{reachOf(fix)}</span>
      </button>
    </li>
  );
}

function RoundRow({ round, now }: { round: Round; now: number }) {
  return (
    <li className={`step past ${round.word === "worse" ? "worse" : ""}`} title={round.what.join("\n")}>
      <i />
      <b>{round.what[0]}</b>
      <em>{resultOf(round)}</em>
      <span>{dayName(localDay(round.date), now)}</span>
    </li>
  );
}

function Sheet({ fix, now, isBusy, onSkip, onBack }: { fix: Fix; now: number; isBusy: boolean; onSkip(): void; onBack: (() => void) | null }) {
  const { canAct } = useMe();
  const last = fix.said[0];
  return (
    <article className="paper" key={idOf(fix)}>
      {onBack && (
        <button className="btn plain back" onClick={onBack}>
          Back
        </button>
      )}
      <header>
        <span>
          Happened {plural(fix.keys.length, "time")}
          {last && `, last ${last.at && dayName(last.at, now).replace(/^(Today|Yesterday)$/, (d) => d.toLowerCase()).replace(/^(\d)/, "on $1")}`}
        </span>
        <div>
          <button className="btn" disabled={!canAct || isBusy} onClick={onSkip}>
            Not this one
          </button>
          <FixButton fix={fix} isMain />
        </div>
      </header>
      <h1>{fix.title}</h1>
      <h2>What you said</h2>
      <ul className="quotes">
        {fix.said.map((s, i) => (
          <li key={i}>
            <p>{s.text}</p>
            <span>{s.project ?? "In chat"}</span>
          </li>
        ))}
      </ul>
      <h2>What would change</h2>
      <p>{fix.change}</p>
      {fix.check && (
        <>
          <h2>How you will know it worked</h2>
          <p>{fix.check}</p>
        </>
      )}
    </article>
  );
}

function Detail({ data, fix, now, isBusy, onSkip }: { data: GrowthData; fix: Fix; now: number; isBusy: boolean; onSkip(): void }) {
  const go = useGo();
  const isWide = useIsWide();
  const { name } = useMe();
  const back = () => go("growth");
  const right = share(data.weeks.at(-1) ?? { runs: 0, right: 0 });
  const sheet = <Sheet fix={fix} now={now} isBusy={isBusy} onSkip={onSkip} onBack={isWide ? null : back} />;
  if (!isWide) return sheet;
  return (
    <>
      <div className="heads">
        <div className="top">
          <h1>{data.fixes.length === 1 ? "1 fix is ready for you." : `${data.fixes.length} fixes are ready for you.`}</h1>
          <p>{covers(data.faults, data.fixes.length, name)}</p>
        </div>
        <button className="sums" onClick={back} aria-label="Back to the trend">
          <Spark data={data} />
          {right !== null && (
            <span className={data.word === "worse" ? "late" : ""}>
              <b>{right}%</b> right this week
            </span>
          )}
          <span>
            <b>{total(data.did)}</b> done for you
          </span>
        </button>
      </div>
      <div className="pair">
        <div className="steps">
          <ul>
            {data.fixes.map((f) => (
              <FixRow key={idOf(f)} fix={f} isOn={f === fix} />
            ))}
          </ul>
          {data.rounds.length > 0 && (
            <ul>
              {[...data.rounds].reverse().map((r) => (
                <RoundRow key={r.date} round={r} now={now} />
              ))}
            </ul>
          )}
        </div>
        {sheet}
      </div>
    </>
  );
}

type Told = { id: number; text: string; undo: string[] | null };

function useSkips() {
  const [told, setTold] = useState<Told | null>(null);
  const [isBusy, setBusy] = useState(false);
  useEffect(() => {
    if (!told) return;
    const t = setTimeout(() => setTold(null), TOLD_MS);
    return () => clearTimeout(t);
  }, [told]);
  const send = async (keys: string[], act: "decline" | "restore") => {
    setBusy(true);
    const result = await fixAct({ keys, act });
    setBusy(false);
    setTold(result.ok ? { id: Date.now(), text: act === "decline" ? "Set aside" : "Put back", undo: act === "decline" ? keys : null } : { id: Date.now(), text: result.why, undo: null });
    return result.ok;
  };
  return { told, isBusy, send, dismiss: () => setTold(null) };
}

type Shown = { fix: string | null; did: Kind | null; at: string | null };

function View({ data, fix, did, at }: { data: GrowthData } & Shown) {
  const now = useNow();
  const go = useGo();
  const { name } = useMe();
  const { told, isBusy, send, dismiss } = useSkips();
  const shown = data.fixes.find((f) => fix !== null && f.keys.includes(fix));
  const isNew = data.weeks.every((w) => !w.runs) && !total(data.did) && !data.fixes.length;

  const skip = async (skipped: Fix) => {
    const next = data.fixes[data.fixes.indexOf(skipped) + 1] ?? data.fixes.find((f) => f !== skipped);
    if (await send(skipped.keys, "decline")) go("growth", next ? { fix: idOf(next) } : {});
  };

  return (
    <>
      {isNew ? (
        <Empty title="Nothing to measure yet.">Send {name} a job in Claude. Each week this page shows how many came out right the first time.</Empty>
      ) : did && total(data.did) ? (
        <Decisions did={data.did} kind={did} at={at} now={now} />
      ) : shown ? (
        <Detail data={data} fix={shown} now={now} isBusy={isBusy} onSkip={() => void skip(shown)} />
      ) : (
        <Overview data={data} now={now} />
      )}
      {told && (
        <div className="problem told" role="status" key={told.id}>
          <span>{told.text}</span>
          <button className="link" onClick={() => (told.undo ? void send(told.undo, "restore") : dismiss())}>
            {told.undo ? "Undo" : "OK"}
          </button>
        </div>
      )}
    </>
  );
}

function Loading() {
  return (
    <main className="page growth" aria-label="Loading">
      <div className="top bones">
        <Bone w={260} h={26} />
        <Bone w={380} />
      </div>
      <div className="trend" />
      <div className="tiles">
        {[0, 1, 2].map((i) => (
          <section key={i} className="tile bones">
            {[52, 80, 66, 74].map((w) => (
              <Bone key={w} w={`${w}%`} h={18} />
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}

export function GrowthPage({ fix, did, at }: { fix: string | null; did: string | null; at: string | null }) {
  const feed = useFeed("growth");
  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;
  return (
    <main className="page growth">
      <View data={feed.data} fix={fix} did={kindIn(did)} at={at} />
      {feed.problem && <Problem why={feed.problem} retry={feed.retry} />}
    </main>
  );
}
