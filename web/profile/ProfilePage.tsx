import { useState } from "react";
import type { Connection, MayColumn, ProfileData, SkillRow } from "../../lib/web/types.ts";
import { collectorAct, useFeed, useNow } from "../feed.ts";
import { dayName, daysAgo, localDay } from "../format.ts";
import { claudeLink, useCharacter, useMe } from "../me.ts";
import { useGo, useGoMy } from "../route.ts";
import { Bone, Failed, Problem } from "../ui/States.tsx";
import { Duo, Picker, shineOf } from "./Picker.tsx";
import { Saved } from "./Saved.tsx";
import { Self } from "./Self.tsx";
import { doWords, readWords } from "../../lib/web/does.ts";
import { brokenConnections, firstSkills, knowingOf, listed, rowProblem, trouble, usesText } from "./words.ts";

type Act = "on" | "retry";
type Said = (why: string | null) => void;
const RECENT_DAYS = 3;

function CollectorButton({ collector, act, name, onSaid }: { collector: string; act: Act; name: string; onSaid: Said }) {
  const { canAct } = useMe();
  const [isBusy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    onSaid(null);
    const result = await collectorAct({ name: collector, act });
    setBusy(false);
    if (!result.ok) onSaid(`${name}: ${rowProblem(result.why)}`);
  };
  return (
    <button className={`btn small ${act === "retry" ? "main" : ""}`} disabled={!canAct || isBusy} onClick={() => void run()}>
      {isBusy ? (act === "on" ? "Turning on" : "Trying") : act === "on" ? "Turn on" : "Try again"}
    </button>
  );
}

function Chip({ c, now, usage, onSaid }: { c: Connection; now: number; usage: ProfileData["usage"]; onSaid: Said }) {
  const { folder } = useMe();
  const last = c.lastUsed ? `Last used ${dayName(c.lastUsed, now)}` : usage === "ready" ? "Not used" : "";
  const isRecent = c.state === "on" && c.lastUsed !== null && daysAgo(c.lastUsed, now) <= RECENT_DAYS;
  return (
    <li className={c.state === "on" ? (isRecent ? "" : "old") : c.state} title={[c.what, c.state === "failed" ? c.failed.why : c.state === "off" ? c.blocked : last].filter(Boolean).join(". ")}>
      <i />
      {c.name}
      {c.state === "failed" && <CollectorButton collector={c.failed.collector} act="retry" name={c.name} onSaid={onSaid} />}
      {c.state === "off" && !c.blocked && <CollectorButton collector={c.collector} act="on" name={c.name} onSaid={onSaid} />}
      {c.state === "off" && c.blocked && (
        <a className="btn small" href={claudeLink(folder, `Set up ${c.name}: ${c.blocked}`)}>
          Set up
        </a>
      )}
    </li>
  );
}

function Connections({ data, now }: { data: ProfileData; now: number }) {
  const { folder } = useMe();
  const [said, setSaid] = useState<string | null>(null);
  const failed = trouble(brokenConnections(data.connections), now);
  return (
    <section className="tile">
      <h2>
        Connections {failed && <span className="late">{failed}</span>}
      </h2>
      {data.usage === "counting" ? (
        <div className="chips">
          {[110, 104, 98, 190, 96, 102, 150, 96].map((w, i) => (
            <Bone key={i} w={w} h={40} />
          ))}
        </div>
      ) : (
        <ul className="chips">
          {data.connections.map((c) => (
            <Chip key={c.id} c={c} now={now} usage={data.usage} onSaid={setSaid} />
          ))}
          <li className="add">
            <a href={claudeLink(folder, "Add a connection or skill: ")}>Add a connection or skill</a>
          </li>
        </ul>
      )}
      {said && (
        <p className="why" role="alert">
          {said}
        </p>
      )}
    </section>
  );
}

function Skills({ data }: { data: ProfileData }) {
  const { name } = useMe();
  const [isAll, setIsAll] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const first = firstSkills(data.skills);
  return (
    <section className="tile">
      <h2>
        Say this to {name}
        {data.usage !== "no-consent" && <span>{data.usage === "counting" ? "Counting" : "Used in 30 days"}</span>}
      </h2>
      <ul className="skills">
        {(isAll ? data.skills : first).map((s) => (
          <Skill key={s.name} s={s} onSaid={setSaid} />
        ))}
      </ul>
      {!data.skills.length && <p className="after">No skills yet.</p>}
      {said && (
        <p className="why" role="alert">
          {said}
        </p>
      )}
      {data.usage === "no-consent" && <p className="after">{name} may not read your Claude history, so uses are not counted.</p>}
      {data.skills.length > first.length && (
        <button className="link" aria-expanded={isAll} onClick={() => setIsAll(!isAll)}>
          {isAll ? "Show fewer" : `Show all ${data.skills.length}`}
        </button>
      )}
    </section>
  );
}

function Skill({ s, onSaid }: { s: SkillRow; onSaid: Said }) {
  const hint = s.trigger ? `“${s.trigger}”` : `/${s.name}`;
  return (
    <li className={s.uses === 0 && !s.failed ? "unused" : ""}>
      <b>{s.title}</b>
      <span title={hint}>{hint}</span>
      {s.failed ? <CollectorButton collector={s.failed.collector} act="retry" name={s.title} onSaid={onSaid} /> : s.uses !== null && <em>{usesText(s.uses)}</em>}
    </li>
  );
}

function May({ columns }: { columns: MayColumn[] }) {
  const { name, folder } = useMe();
  const isEmpty = columns.every((c) => !c.items.length);
  if (isEmpty)
    return (
      <section className="tile">
        <h2>What {name} may do</h2>
        <p className="after">Nothing is written down yet, so {name} asks first. Tell {name} in Claude what it may do without asking.</p>
      </section>
    );
  return (
    <section className="ladder" aria-label={`What ${name} may do`}>
      {columns.map((c) => (
        <div key={c.title}>
          <h2>{c.title}</h2>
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
          {!c.items.length && <p>Nothing</p>}
        </div>
      ))}
      <a href={claudeLink(folder, "Change what you may do without asking: ")}>To change one, tell {name}</a>
    </section>
  );
}

const FIRST_PAGE = "I want a page of my own in the web page. Look at what I have and show me three ideas.";
const NEXT_WIDGET = "I want one more widget on my page: ";

function Pages() {
  const { mods, name, folder } = useMe();
  const goMy = useGoMy();
  if (!mods.tabs.length)
    return (
      <section className="tile">
        <h2>Your own page</h2>
        <div className="first-page">
          <p>What waits for you, your next trip, a price you watch: {name} draws three widgets for it, you pick one, and it gets a tab of its own. No idea yet? Press anyway.</p>
          <a className="btn main" href={claudeLink(folder, FIRST_PAGE)}>
            Make my page
          </a>
        </div>
      </section>
    );
  return (
    <section className="tile">
      <h2>Your pages</h2>
      <ul className="pages">
        {mods.tabs.map((t) => (
          <li key={t.name}>
            <button className="link" onClick={() => goMy(t.name)}>
              {t.title}
            </button>
            {t.paused ? (
              <p className="late">Paused. {t.paused.why}</p>
            ) : (
              <p>
                {t.uses.length ? `Reads ${listed(t.uses.map(readWords))}.` : "Reads nothing."} {t.can.length ? `May ${listed([...new Set(t.can.map(doWords))])}.` : "It can only show."}
              </p>
            )}
          </li>
        ))}
      </ul>
      <a className="link" href={claudeLink(folder, NEXT_WIDGET)}>
        Add a widget
      </a>
    </section>
  );
}

function Known({ known }: Pick<ProfileData, "known">) {
  const { name, folder } = useMe();
  const { bars, well, least } = knowingOf(known);
  return (
    <section className="know">
      <h2>{known.length ? `Knows you well on ${well} of ${known.length} subjects` : `${name} does not know you yet`}</h2>
      {bars.length > 0 && (
        <div aria-hidden="true">
          {bars.map((sure, i) => (
            <i key={i} className={`k${sure}`} />
          ))}
        </div>
      )}
      {least.length > 0 && <p>It knows least about {listed(least)}.</p>}
      {(least.length > 0 || !known.length) && (
        <a className="btn main" href={claudeLink(folder, "Onboard: ask me what you do not know yet")}>
          Let {name} ask me
        </a>
      )}
    </section>
  );
}

function View({ data }: { data: ProfileData }) {
  const now = useNow();
  const { name } = useMe();
  const { id: look, shine } = useCharacter();
  const go = useGo();
  return (
    <div className="self">
      <aside style={shineOf(shine)}>
        <Duo key={look} look={look} />
        <h1>{name}</h1>
        {data.since && <p>Working for you since {dayName(localDay(data.since), now)}</p>}
        <Picker />
        <button className="btn" onClick={() => go("profile", { read: "all" })}>
          Read who {name} is
        </button>
        <Saved saved={data.saved} />
        <Known known={data.known} />
      </aside>
      <div className="rest">
        {data.problems.map((p) => (
          <p key={p} className="why" role="alert">
            {p}
          </p>
        ))}
        <May columns={data.may} />
        <Pages />
        <Connections data={data} now={now} />
        <Skills data={data} />
      </div>
    </div>
  );
}

function Loading() {
  return (
    <main className="page" aria-label="Loading">
      <div className="self">
        <aside>
          <Bone w={180} h={150} />
          <Bone w={120} h={34} />
          <Bone w={190} />
        </aside>
        <div className="rest">
          {[270, 160, 280].map((h) => (
            <section key={h} className="tile bones" style={{ minHeight: h }}>
              <Bone w={140} h={18} />
              <Bone w="70%" h={18} />
              <Bone w="56%" h={18} />
            </section>
          ))}
        </div>
      </div>
    </main>
  );
}

export const ProfilePage = ({ read }: { read: string | null }) => (read === null ? <Overview /> : <Self read={read} />);

function Overview() {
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
