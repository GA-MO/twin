import { useEffect, useRef, useState } from "react";
import { stepLabel } from "../../mods/twin/hooks/lanes.ts";
import type { Answer, Brief, Job, JobDetail, ReportRow } from "../../lib/web/types.ts";
import { useGet, useNow, useSent } from "../feed.ts";
import { dayName, doingNow, duration, plural } from "../format.ts";
import { whenOf } from "../growth/words.ts";
import { claudeLink, useMe } from "../me.ts";
import { Face } from "../live/Face.tsx";
import { OwnButtons } from "../my/OwnButtons.tsx";
import { moodOf } from "../live/scene.ts";
import { AnswersView, deedBy } from "./Answers.tsx";
import { Bubble } from "./Bubble.tsx";
import { FullAnswer } from "./Need.tsx";
import { Bone, Failed } from "./States.tsx";

const CLOSE_MS = 180;

export type Tab = "brief" | "report" | "answers";

export function jobStatus(job: Job, now: number): string {
  if (job.state === "working") return `${job.isQuiet ? `Quiet for ${duration(now - job.activeAt)}` : "Working"}, ${duration(now - job.startedAt)} so far`;
  const at = job.finishedAt ?? job.activeAt;
  const day = dayName(at, now);
  const word = job.state === "paused" ? "Paused" : "Waiting";
  if (day === "Today") return `${word} for ${duration(now - at)}`;
  return `${word} since ${day === "Yesterday" ? "yesterday" : day}`;
}

function InClaude({ title, why, text }: { title: string; why: string; text: string }) {
  const { folder } = useMe();
  const [isCopied, setCopied] = useState(false);
  return (
    <section className="hand">
      <h3>{title}</h3>
      <p>{why}</p>
      <blockquote>{text}</blockquote>
      <div className="row">
        <a className="btn" href={claudeLink(folder, text)}>
          Open in Claude
        </a>
        <button className="btn plain" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
          {isCopied ? "Copied" : "Copy"}
        </button>
      </div>
    </section>
  );
}

function Rows({ rows }: { rows: ReportRow[] }) {
  if (!rows.length) return null;
  return (
    <dl className="rows">
      {rows.map((r) => (
        <div key={r.label}>
          <dt>{r.label}</dt>
          {r.lines.map((l, i) => (
            <dd key={i}>{l}</dd>
          ))}
        </div>
      ))}
    </dl>
  );
}

function BriefView({ brief, answers, name }: { brief: Brief; answers: Answer[]; name: string }) {
  const now = useNow();
  return (
    <>
      {brief.then.map((t) => {
        const by = answers.find((a) => a.at === t.at)?.by ?? null;
        const title = `${deedBy({ by, gates: t.gates }, name)} ${whenOf(t.at, now)}`;
        return t.said ? <Bubble key={t.at} from={by} title={title} said={t.said} isWhole /> : <Bubble key={t.at} from={by} said={`${title}.`} />;
      })}
      {brief.then.length > 0 && <h2 className="origin">The first brief</h2>}
      {brief.goal && <p className="goal">{brief.goal}</p>}
      <Rows rows={brief.rows} />
      {brief.more && <div className="prose" dangerouslySetInnerHTML={{ __html: brief.more }} />}
    </>
  );
}

function Body({ detail, opensAt }: { detail: JobDetail; opensAt: Tab | null }) {
  const { name } = useMe();
  const sentOf = useSent();
  const now = useNow();
  const { job, brief, rows, plan, answers } = detail;
  const [picked, setPicked] = useState(opensAt);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opensAt) tabs.current?.scrollIntoView();
  }, [opensAt]);
  const hasReport = rows.length > 0 || plan !== null;
  const readable: { tab: Tab; label: string }[] = [
    ...(hasReport ? [{ tab: "report" as const, label: plan ? "Plan" : "Report" }] : []),
    ...(brief ? [{ tab: "brief" as const, label: "Brief" }] : []),
    ...(answers.length ? [{ tab: "answers" as const, label: "Answers" }] : []),
  ];
  const wanted = picked ?? (job.state === "working" ? "brief" : "report");
  const tab = (readable.find((r) => r.tab === wanted) ?? readable[0])?.tab;
  return (
    <>
      {job.need && job.need.kind !== "land" && <FullAnswer key={job.turn} job={job} need={job.need} sent={sentOf(job)} />}
      {job.state === "working" && doingNow(job) && <p className="ask-text">{doingNow(job)}</p>}
      {job.need?.kind === "land" && <InClaude title="Land or close" why={job.need.text} text={`Take ${job.id} into this session, tell me what it did, then land it or close it as I say`} />}
      {!job.need && job.landing.next && job.state === "ship" && (
        <InClaude title={stepLabel(job.landing.next)} why={`Landing happens in a chat, where ${name} checks the branch and tells you before anything goes live.`} text={`Take ${job.id} into this session and land it in ${job.landing.next}`} />
      )}
      <OwnButtons at={{ on: "job", job: job.id, title: job.title, state: job.state, project: job.project }} />
      {readable.length > 1 && (
        <div ref={tabs} className="tabs" role="group" aria-label="What to read">
          {readable.map((r) => (
            <button key={r.tab} aria-pressed={r.tab === tab} onClick={() => setPicked(r.tab)}>
              {r.label}
            </button>
          ))}
        </div>
      )}
      {tab === "brief" && brief && <BriefView brief={brief} answers={answers} name={name} />}
      {tab === "report" && plan && (
        <section className="prose">
          <h2>{plan.title}</h2>
          <div dangerouslySetInnerHTML={{ __html: plan.html }} />
        </section>
      )}
      {tab === "report" && <Rows rows={rows} />}
      {tab === "answers" && <AnswersView answers={answers} count={job.answers} now={now} />}
      <p className="ref">
        {detail.branch}
      </p>
    </>
  );
}

export function JobSheet({ job, opensAt = null, onClose }: { job: Job; opensAt?: Tab | null; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const sentOf = useSent();
  const now = useNow();
  const got = useGet<JobDetail>(`/api/job/${encodeURIComponent(job.id)}`, `${job.turn} ${job.state} ${job.landing.next}`);
  const detail = got.state === "ready" ? { ...got.data, job } : null;

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const close = () => {
    dialog.current?.close();
    setTimeout(onClose, CLOSE_MS);
  };

  return (
    <dialog
      ref={dialog}
      className="sheet"
      aria-label={job.title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="sheet-in">
        <header>
          <div>
            <span className="from">
              <Face who="worker" mood={moodOf(job, sentOf(job))} size={36} id={job.id} />
              {job.project}
            </span>
            <button className="btn plain small" onClick={close}>
              Close
            </button>
          </div>
          <h1>{job.title}</h1>
          <p>{jobStatus(job, now)}</p>
        </header>
        {detail && <Body detail={detail} opensAt={opensAt} />}
        {got.state === "failed" && <Failed why={got.why} retry={got.retry} />}
        {got.state === "loading" && (
          <div className="bones" aria-label="Loading">
            <Bone w="100%" />
            <Bone w="92%" />
            <Bone w="60%" />
            <Bone w="100%" h={90} />
          </div>
        )}
      </div>
    </dialog>
  );
}
