import type { Job, Sub } from "../../lib/web/types.ts";
import type { Sent } from "../feed.ts";
import { duration, plural } from "../format.ts";
import { QuickAnswers, Said } from "../ui/Need.tsx";
import { isOver, isWaiting } from "./scene.ts";

export const subNote = (s: Sub) => (s.isRunning ? "Working now" : `${plural(s.calls, "tool call")}, ${duration(s.activeAt - s.startedAt)}`);

const waited = (ms: number) => (ms < 60_000 ? "Asked just now" : `Waiting ${duration(ms)}`);

function subsLabel(subs: Sub[]): string {
  const working = subs.filter((s) => s.isRunning).length;
  return working ? `${plural(working, "subagent")} working` : `${plural(subs.length, "subagent")} done`;
}

function nowText(job: Job): string {
  if (job.need?.kind === "question" && job.need.list.length) return job.need.list[0]!;
  return job.need?.text || job.now;
}

export function JobCard({ job, sent, isOpened, now, onToggle, onDetails }: { job: Job; sent: Sent | null; isOpened: boolean; now: number; onToggle(): void; onDetails(): void }) {
  const isAsking = isWaiting(job) && !sent;
  const time = isOver(job) ? "Finished" : isWaiting(job) && job.finishedAt !== null ? waited(now - job.finishedAt) : job.isQuiet ? `Quiet for ${duration(now - job.activeAt)}` : now - job.startedAt < 60_000 ? "Just now" : duration(now - job.startedAt);
  const isWorking = job.subs.some((s) => s.isRunning);
  return (
    <article className={["card", isAsking ? "ask" : "", isOver(job) ? "over" : "", sent ? "held" : "", isOpened ? "opened" : ""].filter(Boolean).join(" ")}>
      <div className="pj">{job.project}</div>
      <h2>{job.title}</h2>
      <p>{nowText(job) || "Starting"}</p>
      {isAsking && job.need && <QuickAnswers job={job} need={job.need} onOpen={onDetails} />}
      {sent && <Said job={job} sent={sent} />}
      <footer>
        <span>{time}</span>
        {!isAsking && (isOpened || !job.subs.length) && (
          <button className={`chip ${isOpened ? "on" : ""}`} onClick={onDetails}>
            Details
          </button>
        )}
        {job.subs.length > 0 && (
          <button className={`chip ${isWorking || isOpened ? "on" : ""}`} aria-expanded={isOpened} onClick={onToggle}>
            {isOpened ? "Close" : subsLabel(job.subs)}
          </button>
        )}
      </footer>
    </article>
  );
}
