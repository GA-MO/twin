import { statSync } from "node:fs";
import { CLOCK_SLACK_MS, type History, historyOf, turnSender } from "../decisions.ts";
import { isFromWeb, type RunView, transcriptOf } from "../dispatch.ts";
import { loadProfile } from "../profile.ts";
import { redact } from "../transcript.ts";
import { sentWords, spoken, type Turn, turnsOf } from "./brief.ts";
import { before } from "./decided.ts";
import type { Answer, AnswerCount } from "./types.ts";

const SETTLES_MS = 60_000;

type Sent = Pick<History, "commands" | "decisions">;
const NOTHING_READ: Sent = { commands: [], decisions: [] };

const BY = { owner: "you", twin: "twin" } as const;

export function answersIn(run: RunView, turns: Turn[], { commands, decisions }: Sent): Answer[] {
  return turns.flatMap((t, i): Answer[] => {
    const previous = turns[i - 1];
    if (!previous || t.isCheck) return [];
    const sender = turnSender(commands, run.id, previous.sentAt, t.sentAt);
    const by = isFromWeb(run.id, t.n) ? "you" : sender && BY[sender];
    const corrected = decisions.find((d) => d.run === run.id && +d.at > previous.sentAt && +d.at <= t.sentAt + CLOCK_SLACK_MS && d.corrected)?.corrected;
    const isLast = !turns.slice(i + 1).some((later) => !later.isCheck && later.sentAt < +(corrected?.at ?? 0));
    const changed = by === "twin" && isLast ? corrected : null;
    const { gates, said } = sentWords(t.prompt);
    return [
      {
        turn: t.n,
        at: t.sentAt,
        by,
        ...before(run, turns, i, t.sentAt),
        gates,
        said: said ? spoken(said) : null,
        changed: changed ? { at: +changed.at, said: redact(changed.said) } : null,
      },
    ];
  });
}

export function countOf(answers: Answer[]): AnswerCount {
  const by = (who: Answer["by"]) => answers.filter((a) => a.by === who).length;
  return { twin: by("twin"), you: by("you"), unknown: by(null), changed: answers.filter((a) => a.changed).length };
}

export function createAnswers() {
  const chats = new Map<string, { size: number; sent: Sent }>();
  const known = new Map<string, { sign: string; answers: Answer[] }>();

  const sentFrom = (chat: string | null): Sent => {
    const file = chat && transcriptOf(chat);
    if (!file) return NOTHING_READ;
    const { size } = statSync(file);
    const read = chats.get(chat);
    if (read?.size === size) return read.sent;
    const { commands, decisions } = historyOf([file]);
    chats.set(chat, { size, sent: { commands, decisions } });
    return { commands, decisions };
  };

  return (run: RunView, now: number): Answer[] => {
    if (run.turn < 2) return [];
    const canRead = loadProfile().sources.claudeCode;
    const sign = `${run.turn} ${run.owner} ${canRead}`;
    const last = known.get(run.id);
    if (last?.sign === sign) return last.answers;
    const answers = answersIn(run, turnsOf(run.id), canRead ? sentFrom(run.owner) : NOTHING_READ);
    if (now - (answers.at(-1)?.at ?? 0) > SETTLES_MS) known.set(run.id, { sign, answers });
    return answers;
  };
}
