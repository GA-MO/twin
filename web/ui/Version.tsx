import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Engine } from "../../lib/web/types.ts";
import { collectorAct, updateAct, useGet, useNow } from "../feed.ts";
import { agoOf } from "../format.ts";
import { Face, type Mood } from "../live/Face.tsx";
import { claudeLink, useMe } from "../me.ts";
import { keep, recall } from "./memory.ts";
import { changeOf, offerOf, type Offer } from "./release.ts";

type Doing = { state: "idle" } | { state: "updating" } | { state: "restarting" } | { state: "checking" } | { state: "failed"; why: string };

const REFRESH_MS = 10 * 60_000;
const OFFER_AFTER_MS = 1_500;
const PANEL = "version";
const CLOSES_MS = 220;

const STAGES = ["Getting it and setting up", "Starting again"];
const STAGE_WORDS = ["Your notes and rules stay as they are.", "This page comes back by itself."];

const isTyping = () => document.querySelector("dialog[open]") !== null || document.activeElement?.matches("input,textarea") === true;

function statusOf({ version, next, check }: Engine, offer: Offer, name: string, now: number): string {
  if (offer === "updated") return "This is what is new.";
  if (next?.hold) return `${name}'s code was changed on this computer, so ${name} has to combine the two.`;
  if (next) return `You have ${version}. Your notes and rules stay as they are.`;
  if (!check) return "This copy has nowhere to get newer versions from.";
  const last = check.at === null ? null : agoOf(check.at, now).toLowerCase();
  if (check.failed) return last ? `The last check for a newer one failed. It last worked ${last}.` : "The check for a newer one failed.";
  return last ? `The newest one. Checked ${last}.` : "Not checked for a newer one yet.";
}

function titleOf({ version, next }: Engine, offer: Offer, isUpdating = false): string {
  if (offer === "updated") return `You are on ${version}`;
  if (isUpdating) return next?.version ? `Updating to ${next.version}` : "Updating";
  if (next) return next.version ? `${next.version} is ready` : "Small fixes are ready";
  return `Version ${version}`;
}

function Changes({ changes }: { changes: string[] }) {
  const [isLong, setLong] = useState(false);
  const read = changes.map(changeOf);
  return (
    <>
      <ul>
        {read.map((c) => (
          <li key={c.head}>
            <b>{c.head}</b>
            {isLong && c.more && <span>{c.more}</span>}
          </li>
        ))}
      </ul>
      {read.some((c) => c.more) && (
        <button className="link" onClick={() => setLong(!isLong)}>
          {isLong ? "Read less" : "Read more"}
        </button>
      )}
    </>
  );
}

function Progress({ at }: { at: number }) {
  return (
    <ol className="stages">
      {STAGES.map((stage, i) => (
        <li key={stage} className={i < at ? "past" : i === at ? "here" : ""}>
          <i />
          {stage}
        </li>
      ))}
    </ol>
  );
}

export function Version() {
  const { name, folder, canAct } = useMe();
  const now = useNow();
  const got = useGet<Engine>("/api/engine", Math.floor(now / REFRESH_MS));
  const [doing, setDoing] = useState<Doing>({ state: "idle" });
  const [from, setFrom] = useState(() => recall("updatedFrom"));
  const panel = useRef<HTMLElement>(null);
  const engine = got.state === "ready" ? got.data : null;
  const offer = engine && offerOf(engine, { offered: recall("offered"), from });

  const ready = engine?.next?.version ?? null;

  useEffect(() => {
    if (offer !== "updated" && (offer !== "new" || !canAct)) return;
    const isElsewhere = () => offer === "new" && (document.hidden || recall("offered") === ready);
    const t = setTimeout(() => !isTyping() && !isElsewhere() && panel.current?.showPopover(), offer === "updated" ? 0 : OFFER_AFTER_MS);
    return () => clearTimeout(t);
  }, [offer, ready, canAct]);

  if (!engine || !offer) return null;
  const { version, next, check } = engine;
  const isUpdating = doing.state === "updating" || doing.state === "restarting";
  const stage = doing.state === "restarting" ? 1 : 0;
  const isReady = isUpdating || (next !== null && offer !== "updated");
  const mood: Mood = isUpdating ? "work" : next?.hold ? "quiet" : "look";
  const changes = isReady ? (next?.changes ?? []) : engine.changes;

  const update = async () => {
    setDoing({ state: "updating" });
    keep("updatedFrom", version);
    const result = await updateAct();
    if (!result.ok) keep("updatedFrom", null);
    setDoing(result.ok ? { state: "restarting" } : { state: "failed", why: result.why });
  };
  const checkAgain = async () => {
    setDoing({ state: "checking" });
    const result = await collectorAct({ name: "update", act: "retry" });
    setDoing(result.ok ? { state: "idle" } : { state: "failed", why: result.why });
    if (got.state === "ready") got.retry();
  };
  const onToggle = (isOpen: boolean) => {
    if (isUpdating) return;
    if (!isOpen) return void setTimeout(() => setFrom(null), CLOSES_MS);
    keep("updatedFrom", null);
    if (ready) keep("offered", ready);
    if (doing.state === "failed") setDoing({ state: "idle" });
  };
  const hide = (text: string, look: string): ReactNode => (
    <button className={`btn ${look}`} popoverTarget={PANEL} popoverTargetAction="hide">
      {text}
    </button>
  );

  return (
    <>
      <button className={`version ${isReady ? "new" : check?.failed ? "late" : ""}`} popoverTarget={PANEL} aria-label={isReady ? undefined : `Version ${version}`}>
        {isReady ? (isUpdating ? "Updating" : next?.version ? `Update to ${next.version}` : "Update") : version}
      </button>
      <section ref={panel} id={PANEL} popover="auto" className="release" aria-label="Version" onToggle={(e) => onToggle(e.newState === "open")}>
        <header>
          <Face who="twin" mood={mood} size={isReady || offer === "updated" ? 92 : 56} id={PANEL} />
          <h2>{titleOf(engine, offer, isUpdating)}</h2>
          <p role="status">{isUpdating ? STAGE_WORDS[stage] : statusOf(engine, offer, name, now)}</p>
        </header>
        <div className="news">{isUpdating ? <Progress at={stage} /> : changes.length > 0 && <Changes changes={changes} />}</div>
        {doing.state === "failed" && (
          <p className="why" role="alert">
            {doing.why}
          </p>
        )}
        {isReady && !isUpdating && (
          <footer>
            {next?.hold ? (
              <a className="btn main" href={claudeLink(folder, `Update twin${next.version ? ` to ${next.version}` : ""} and keep the changes made on this computer`)}>
                Ask {name}
              </a>
            ) : (
              <button className="btn main" disabled={!canAct} onClick={() => void update()}>
                {doing.state === "failed" ? "Try again" : "Update now"}
              </button>
            )}
            {hide("Later", "plain")}
          </footer>
        )}
        {offer === "updated" && <footer>{hide("Got it", "")}</footer>}
        {!next && check && (check.failed || check.at === null) && (
          <footer>
            <button className="btn" disabled={!canAct || doing.state === "checking"} onClick={() => void checkAgain()}>
              {doing.state === "checking" ? "Checking" : "Check again"}
            </button>
          </footer>
        )}
      </section>
    </>
  );
}
