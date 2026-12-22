import { useState } from "react";
import type { Connection, MayColumn, ProfileData, SkillRow } from "../../lib/web/types.ts";
import { collectorAct, useFeed, useNow } from "../feed.ts";
import { dayName } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { Bone, Failed, Problem } from "../ui/States.tsx";
import { firstSkills, heading, rowProblem, usesText } from "./words.ts";

type Act = "on" | "retry";
type Doing = { state: "idle" } | { state: "busy" } | { state: "failed"; why: string };

function useCollector(name: string, act: Act) {
  const [doing, setDoing] = useState<Doing>({ state: "idle" });
  const run = async () => {
    setDoing({ state: "busy" });
    const result = await collectorAct({ name, act });
    setDoing(result.ok ? { state: "idle" } : { state: "failed", why: result.why });
  };
  return { doing, run };
}

function CollectorButton({ act, doing, run }: { act: Act; doing: Doing; run(): void }) {
  const { canAct } = useMe();
  const isBusy = doing.state === "busy";
  return (
    <button className={`btn small ${act === "retry" ? "main" : ""}`} disabled={!canAct || isBusy} onClick={run}>
      {isBusy ? (act === "on" ? "Turning on" : "Trying") : act === "on" ? "Turn on" : "Try again"}
    </button>
  );
}

function Fixable({ collector, act, name, what, why }: { collector: string; act: Act; name: string; what: string; why: string | null }) {
  const { doing, run } = useCollector(collector, act);
  const detail = doing.state === "failed" ? doing.why : why;
  const problem = detail && rowProblem(detail, doing.state === "failed");
  return (
    <li className={act === "on" ? "off" : ""}>
      <b>{name}</b>
      <span>{what}</span>
      <CollectorButton act={act} doing={doing} run={run} />
      {problem && (
        <p title={detail ?? ""} role={doing.state === "failed" ? "alert" : undefined}>
          {problem}
        </p>
      )}
    </li>
  );
}

function ConnectionRow({ c, now, usage }: { c: Connection; now: number; usage: ProfileData["usage"] }) {
  const { name } = useMe();
  if (c.state === "failed") return <Fixable collector={c.failed.collector} act="retry" name={c.name} what={c.what} why={c.failed.why} />;
  if (c.state === "off" && !c.blocked) return <Fixable collector={c.collector} act="on" name={c.name} what={c.what} why={null} />;
  const last = c.lastUsed ? dayName(c.lastUsed, now) : usage === "ready" ? "Not used" : "";
  return (
    <li className={c.state === "off" || (!c.lastUsed && usage === "ready") ? "off" : ""}>
      <b>{c.name}</b>
      <span>{c.what}</span>
      <em>{c.state === "off" ? "Off" : last}</em>
      {c.state === "off" && c.blocked && <p title={c.blocked}>Ask {name} in Claude to set this up.</p>}
    </li>
  );
}

function Skill({ s }: { s: SkillRow }) {
  const hint = s.trigger ? `“${s.trigger}”` : `/${s.name}`;
  if (s.failed) return <Fixable collector={s.failed.collector} act="retry" name={s.title} what={hint} why={s.failed.why} />;
  return (
    <li className={s.uses === 0 ? "off" : ""}>
      <b>{s.title}</b>
      <span>{hint}</span>
      {s.uses !== null && <em>{usesText(s.uses)}</em>}
    </li>
  );
}

function May({ columns }: { columns: MayColumn[] }) {
  const { name, folder } = useMe();
  const isEmpty = columns.every((c) => !c.items.length);
  return (
    <section className="may">
      <header>
        <h2>What {name} may do</h2>
        <a href={claudeLink(folder, "")}>To change one, tell {name}</a>
      </header>
      {isEmpty ? (
        <p className="none">Nothing is written down yet, so {name} asks first. Tell {name} in Claude what it may do without asking.</p>
      ) : (
        <div className="columns">
          {columns.map((c) => (
            <section key={c.title} className={c.title === "Asks you first" ? "raised" : c.title === "Never" ? "" : "alone"}>
              <h3>{c.title}</h3>
              {c.items.map((item) => (
                <details key={item.text}>
                  <summary>
                    {item.text}
                    {item.tag && <i>{item.tag}</i>}
                  </summary>
                  {item.when.map((w) => (
                    <p key={w}>{w}</p>
                  ))}
                </details>
              ))}
              {!c.items.length && <p className="none">Nothing</p>}
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

const USED: Record<ProfileData["usage"], string> = { ready: "Used in the last 30 days", counting: "Counting the last 30 days", "no-consent": "" };

function View({ data }: { data: ProfileData }) {
  const now = useNow();
  const { name, folder } = useMe();
  const [isAll, setIsAll] = useState(false);
  const { title, more } = heading(data, now);
  const first = firstSkills(data.skills);
  const isCounting = data.usage === "counting";
  return (
    <>
      <div className="top with">
        <div>
          <h1>{title}</h1>
          <p>{more}</p>
        </div>
        <a className="btn" href={claudeLink(folder, "Add a connection or skill: ")}>
          Add a connection or skill
        </a>
      </div>
      {data.problems.map((p) => (
        <p key={p} className="unread" role="alert">
          {p}
        </p>
      ))}
      <div className="has">
        <section>
          <header>
            <h2>Connections</h2>
            <span>Last used</span>
          </header>
          {isCounting ? (
            <Rows />
          ) : (
            <ul>
              {data.connections.map((c) => (
                <ConnectionRow key={c.id} c={c} now={now} usage={data.usage} />
              ))}
            </ul>
          )}
          {!data.connections.length && <p className="none">Nothing is connected yet.</p>}
        </section>
        <section>
          <header>
            <h2>Skills</h2>
            <span>{USED[data.usage]}</span>
            {!isCounting && data.skills.length > first.length && (
              <button className="link" aria-expanded={isAll} onClick={() => setIsAll(!isAll)}>
                {isAll ? "Show fewer" : `Show all ${data.skills.length}`}
              </button>
            )}
          </header>
          {isCounting ? (
            <Rows />
          ) : (
            <ul>
              {(isAll ? data.skills : first).map((s) => (
                <Skill key={s.name} s={s} />
              ))}
            </ul>
          )}
          {!data.skills.length && <p className="none">No skills yet.</p>}
          {data.usage === "no-consent" && <p className="none">{name} may not read your Claude history, so uses are not counted.</p>}
        </section>
      </div>
      <May columns={data.may} />
    </>
  );
}

const Rows = () => (
  <div className="bones rows">
    {[46, 62, 54, 66, 48, 58, 50, 60, 44].map((w, i) => (
      <Bone key={i} w={`${w}%`} h={16} />
    ))}
  </div>
);

function Loading() {
  return (
    <main className="page" aria-label="Loading">
      <div className="top bones">
        <Bone w={230} h={26} />
        <Bone w={280} />
      </div>
      <div className="has">
        {[0, 1].map((i) => (
          <section key={i}>
            <Rows />
          </section>
        ))}
      </div>
    </main>
  );
}

export function ProfilePage() {
  const feed = useFeed("profile");
  if (feed.state === "loading") return <Loading />;
  if (feed.state === "failed") return <Failed why={feed.why} retry={feed.retry} />;
  return (
    <main className="page">
      <View data={feed.data} />
      {feed.problem && <Problem why={feed.problem} retry={feed.retry} />}
    </main>
  );
}
