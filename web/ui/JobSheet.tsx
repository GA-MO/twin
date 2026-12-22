import { useEffect, useRef, useState } from "react";
import type { Job, JobDetail } from "../../lib/web/types.ts";
import { useGet, useNow, useSent } from "../feed.ts";
import { dayName, duration, plural } from "../format.ts";
import { claudeLink, useMe } from "../me.ts";
import { FullAnswer } from "./Need.tsx";
import { Bone, Failed } from "./States.tsx";

const CLOSE_MS = 180;

export function jobStatus(job: Job, now: number): string {
  if (job.state === "working") return `${job.isQuiet ? `Quiet for ${duration(now - job.activeAt)}` : "Working"}, ${duration(now - job.startedAt)} so far`;
  const at = job.finishedAt ?? job.activeAt;
  const day = dayName(at, now);
  const isWaiting = job.state === "asking" || job.state === "stuck";
  if (day === "Today") return isWaiting ? `Waiting for ${duration(now - at)}` : "Finished today";
  return `${isWaiting ? "Waiting since" : "Finished"} ${day === "Yesterday" ? "yesterday" : day}`;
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

function Body({ detail }: { detail: JobDetail }) {
  const { name } = useMe();
  const sentOf = useSent();
  const { job, rows, plan } = detail;
  return (
    <>
      {job.need && <FullAnswer key={job.turn} job={job} need={job.need} sent={sentOf(job)} />}
      {job.state === "working" && job.now && <p className="ask-text">{job.now}</p>}
      {!job.need && job.state !== "working" && job.commits > 0 && (
        <InClaude title={`Land ${plural(job.commits, "commit")}`} why={`Landing happens in a chat, where ${name} checks the branch and tells you before anything goes live.`} text={`Take ${job.id} into this session and land it`} />
      )}
      {plan && (
        <section className="prose">
          <h2>{plan.title}</h2>
          <div dangerouslySetInnerHTML={{ __html: plan.html }} />
        </section>
      )}
      {rows.length > 0 && (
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
      )}
      <p className="ref">
        {detail.branch}
      </p>
    </>
  );
}

export function JobSheet({ job, onClose }: { job: Job; onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const now = useNow();
  const got = useGet<JobDetail>(`/api/job/${encodeURIComponent(job.id)}`, `${job.turn} ${job.state} ${job.commits}`);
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
            <span>{job.project}</span>
            <button className="btn plain small" onClick={close}>
              Close
            </button>
          </div>
          <h1>{job.title}</h1>
          <p>{jobStatus(job, now)}</p>
        </header>
        {detail && <Body detail={detail} />}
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
