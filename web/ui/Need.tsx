import { type ReactNode, useState } from "react";
import type { Job, LockPick, Need } from "../../lib/web/types.ts";
import { reply, type Sent, undo } from "../feed.ts";
import { plural } from "../format.ts";
import { useMe } from "../me.ts";

const GATE_WORDS: Record<string, string> = { push: "the push", "shared-write": "the change others will see", delete: "the delete" };
const gateWords = (gates: string[]) => gates.map((g) => GATE_WORDS[g] ?? g).join(" and ");
export const approveLabel = (gates: string[]) => `Approve ${gateWords(gates)}`;

const shorten = (text: string, max = 120) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

function say(job: Job, text: string) {
  reply({ run: job.id, turn: job.turn, reply: { kind: "text", text } }, shorten(text));
}
const approve = (job: Job, gates: string[]) => reply({ run: job.id, turn: job.turn, reply: { kind: "approve" } }, approveLabel(gates));

export function openLabel(need: Need): string {
  if (need.kind === "question") return need.list.length ? `Answer ${plural(need.list.length, "question")}` : "Write an answer";
  if (need.kind === "pick") return need.locks.length > 1 ? `Pick ${need.locks.length} designs` : "Pick a design";
  if (need.kind === "approve") return "See what it asks";
  if (need.kind === "land") return "Land or close";
  return need.canReply ? "Reply" : "See what happened";
}

export function QuickAnswers({ job, need, onOpen }: { job: Job; need: Need; onOpen(): void }) {
  const { canAct } = useMe();
  const quick: { label: string; run(): void }[] =
    need.kind === "approve" && need.gates.length
      ? [{ label: approveLabel(need.gates), run: () => approve(job, need.gates) }]
      : need.kind === "question" && !need.list.length
        ? need.answers.map((a) => ({ label: a, run: () => say(job, a) }))
        : [];
  return (
    <div className="opts">
      {quick.map((q, i) => (
        <button key={q.label} className={i ? "btn" : "btn main"} disabled={!canAct} onClick={q.run}>
          {q.label}
        </button>
      ))}
      <button className={quick.length ? "btn plain" : "btn main"} onClick={onOpen}>
        {openLabel(need)}
      </button>
    </div>
  );
}

const SENT_WORDS = { held: "Sending in a moment", sending: "Sending", sent: "Sent", failed: "Not sent" } as const;

export function Said({ job, sent }: { job: Job; sent: Sent }) {
  return (
    <div className="said" role="status">
      <span>{SENT_WORDS[sent.state]}. You said</span>
      <p>{sent.label}</p>
      {sent.state === "failed" && <p className="why">{sent.why}</p>}
      {sent.state === "held" && (
        <button className="link" onClick={() => undo(job.id)}>
          Undo
        </button>
      )}
      {sent.state === "failed" && (
        <div className="row">
          {!sent.moved && (
            <button className="link" onClick={() => reply(sent.body, sent.label)}>
              Send again
            </button>
          )}
          <button className="link" onClick={() => undo(job.id)}>
            {sent.moved ? "OK" : "Change it"}
          </button>
        </div>
      )}
    </div>
  );
}

function Send({ label, disabled }: { label: string; disabled: boolean }) {
  const { canAct } = useMe();
  return (
    <div className="send">
      <button className="btn main" type="submit" disabled={disabled || !canAct}>
        {label}
      </button>
      {!canAct && <span>This page is read-only.</span>}
    </div>
  );
}

function Form({ onSend, children }: { onSend(): void; children: ReactNode }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSend();
      }}
    >
      {children}
    </form>
  );
}

const drafts = new Map<string, string[]>();

function useDraft(job: Job, count: number): [string[], (index: number, text: string) => void] {
  const key = `${job.id} ${job.turn} ${count}`;
  const [texts, setTexts] = useState(() => drafts.get(key) ?? Array.from({ length: count }, () => ""));
  const write = (index: number, text: string) => {
    const next = texts.with(index, text);
    drafts.set(key, next);
    setTexts(next);
  };
  return [texts, write];
}

function Questions({ job, list }: { job: Job; list: string[] }) {
  const [texts, write] = useDraft(job, list.length);
  const filled = texts.flatMap((t, i) => (t.trim() ? [`${i + 1}. ${t.trim()}`] : []));
  const left = list.length - filled.length;
  return (
    <Form onSend={() => say(job, filled.join("\n"))}>
      <ol className="asks">
        {list.map((q, i) => (
          <li key={i}>
            <label>
              <span>{i + 1}</span>
              {q}
              <textarea rows={1} value={texts[i]} placeholder="Your answer" onChange={(e) => write(i, e.target.value)} />
            </label>
          </li>
        ))}
      </ol>
      <Send label={left && filled.length ? `Send ${filled.length} of ${list.length} answers` : "Send answers"} disabled={!filled.length} />
    </Form>
  );
}

function FreeText({ job, label, isAlone }: { job: Job; label: string; isAlone: boolean }) {
  const [[text = ""], write] = useDraft(job, 1);
  return (
    <Form onSend={() => say(job, text.trim())}>
      <label className="free">
        {!isAlone && <span>Or in your own words</span>}
        <textarea rows={3} value={text} placeholder={label} onChange={(e) => write(0, e.target.value)} />
      </label>
      <Send label="Send" disabled={!text.trim()} />
    </Form>
  );
}

function Pick({ job, locks }: { job: Job; locks: LockPick[] }) {
  const [picks, setPicks] = useState<Record<string, string>>({});
  const isReady = locks.every((l) => picks[l.id]);
  const label = locks.flatMap((l) => (picks[l.id] ? [`${l.part}: ${picks[l.id]}`] : [])).join(", ");
  return (
    <Form onSend={() => reply({ run: job.id, turn: job.turn, reply: { kind: "pick", picks, text: "" } }, shorten(label))}>
      {locks.map((l) => (
        <fieldset key={l.id} className="lock">
          <legend>{l.part}</legend>
          {l.options.map((o) => (
            <label key={o.name} className="option">
              <input type="radio" name={l.id} checked={picks[l.id] === o.name} onChange={() => setPicks({ ...picks, [l.id]: o.name })} />
              {o.image && <img src={o.image} alt={`${l.part}, ${o.name}`} loading="lazy" />}
              <b>{o.name}</b>
              <span>{o.why}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <Send label={isReady ? "Build this" : locks.length > 1 ? "Pick one for each part" : "Pick one"} disabled={!isReady} />
    </Form>
  );
}

export function FullAnswer({ job, need, sent }: { job: Job; need: Exclude<Need, { kind: "land" }>; sent: Sent | null }) {
  const { canAct } = useMe();
  const hasQuick = need.kind === "approve" || need.kind === "pick" || (need.kind === "question" && !need.list.length && need.answers.length > 0);
  return (
    <section className="need">
      {need.text && <p className="ask-text">{need.text}</p>}
      {sent ? (
        <Said job={job} sent={sent} />
      ) : (
        <>
          {need.kind === "question" && need.list.length > 0 && <Questions job={job} list={need.list} />}
          {need.kind === "pick" && <Pick job={job} locks={need.locks} />}
          {hasQuick && (
            <div className="opts">
              {need.kind === "approve" && (
                <button className="btn main" disabled={!canAct} onClick={() => approve(job, need.gates)}>
                  {approveLabel(need.gates)}
                </button>
              )}
              {need.kind === "question" &&
                need.answers.map((a, i) => (
                  <button key={a} className={i ? "btn" : "btn main"} disabled={!canAct} onClick={() => say(job, a)}>
                    {a}
                  </button>
                ))}
            </div>
          )}
          {!(need.kind === "question" && need.list.length > 0) && !(need.kind === "stuck" && !need.canReply) && <FreeText job={job} label={need.kind === "stuck" ? "Tell the worker what to do next" : "Your answer"} isAlone={!hasQuick} />}
        </>
      )}
    </section>
  );
}
