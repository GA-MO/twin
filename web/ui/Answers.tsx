import type { Answer, AnswerCount } from "../../lib/web/types.ts";
import { plural } from "../format.ts";
import { approvedOf, momentOf, whenOf } from "../growth/words.ts";
import { useMe } from "../me.ts";
import { Bubble } from "./Bubble.tsx";

export const answeredWords = (name: string, { twin }: AnswerCount) => `${name} answered ${plural(twin, "time")}`;

const deedOf = (a: Pick<Answer, "gates">) => (a.gates.length ? `approved ${approvedOf(a.gates)}` : "answered");

export function deedBy(a: Pick<Answer, "by" | "gates">, name: string): string {
  const deed = deedOf(a);
  if (a.by === null) return deed.charAt(0).toUpperCase() + deed.slice(1);
  return `${a.by === "you" ? "You" : name} ${deed}`;
}

function countWords(name: string, count: AnswerCount): string {
  const said = [count.twin && answeredWords(name, count), count.you && `${count.twin ? "you" : "You"} answered ${plural(count.you, "time")}`].filter(Boolean).join(", ");
  const rest = count.unknown ? `${said ? " " : ""}It is not known who gave ${plural(count.unknown, "answer")}.` : count.you ? "" : " You have not had to answer this job.";
  return `${said && `${said}.`}${rest}`;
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
              {heard && <Bubble from="worker" said={heard} />}
              {a.said && <Bubble from={a.by} said={a.said} />}
              {a.changed && <Bubble from="you" title={`You changed it ${whenOf(a.changed.at, now)}`} said={a.changed.said} isLate />}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
