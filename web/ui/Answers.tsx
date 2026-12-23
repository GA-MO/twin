import { useState } from "react";
import type { Answer, AnswerCount, Spoken } from "../../lib/web/types.ts";
import { plural } from "../format.ts";
import { approvedOf, momentOf, whenOf } from "../growth/words.ts";
import { Face, type Who } from "../live/Face.tsx";
import { useMe } from "../me.ts";

const LONG = 260;

export const answeredWords = (name: string, { twin }: AnswerCount) => `${name} answered ${plural(twin, "time")}`;

function Bubble({ from, spoken }: { from: Who | "you" | null; spoken: Spoken }) {
  const isLong = [spoken.text, ...spoken.list].join(" ").length > LONG;
  const [isOpen, setOpen] = useState(!isLong);
  return (
    <div className={`bubble ${from === "worker" ? "" : "reply"}`}>
      {from === "you" ? <span className="me">You</span> : from ? <Face who={from} mood={from === "twin" ? "look" : "listen"} size={30} id={from} /> : <span />}
      <div>
        <div className={isOpen ? "" : "cut"}>
          {spoken.text && <p>{spoken.text}</p>}
          {spoken.list.length > 0 && (
            <ol>
              {spoken.list.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ol>
          )}
        </div>
        {isLong && (
          <button className="link" onClick={() => setOpen(!isOpen)}>
            {isOpen ? "Show less" : "Show all"}
          </button>
        )}
      </div>
    </div>
  );
}

const deedOf = (a: Answer) => (a.gates.length ? `approved ${approvedOf(a.gates)}` : "answered");

function deedBy(a: Answer, name: string): string {
  const deed = deedOf(a);
  if (a.by === null) return deed.charAt(0).toUpperCase() + deed.slice(1);
  return `${a.by === "you" ? "You" : name} ${deed}`;
}

function countWords(name: string, count: AnswerCount): string {
  const said = [count.twin && answeredWords(name, count), count.you && `you answered ${plural(count.you, "time")}`].filter(Boolean).join(", ");
  const rest = count.unknown ? `${said ? " " : ""}It is not known who gave ${plural(count.unknown, "answer")}.` : count.you ? "" : " You have not had to answer this job.";
  return `${said ? `${said.charAt(0).toUpperCase() + said.slice(1)}.` : ""}${rest}`;
}

export function AnswersView({ answers, count, now }: { answers: Answer[]; count: AnswerCount; now: number }) {
  const { name } = useMe();
  return (
    <div className="answers">
      <p>{countWords(name, count)}</p>
      <ol>
        {answers.toReversed().map((a) => {
          const heard = a.asked ?? a.reported;
          return (
            <li key={a.turn}>
              <h3>
                {deedBy(a, name)}
                <time>{momentOf(a.at, now)}</time>
              </h3>
              {heard && <Bubble from="worker" spoken={heard} />}
              {a.said && <Bubble from={a.by} spoken={a.said} />}
              {a.changed && (
                <p className="changed">
                  You changed it {whenOf(a.changed.at, now)}: {a.changed.said}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
