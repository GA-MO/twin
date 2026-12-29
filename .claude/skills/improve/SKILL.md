---
name: improve
description: "Improve the agent and the owner's mode skill from how the owner actually used it. Use for \"improve\", \"ปรับตัว\", \"ทำไม่เหมือนฉัน\", or when the brief shows the feedback reminder. Also use to record feedback (\"จด feedback: …\", \"ไม่ควร…\") and for \"eval\", \"วัดผล\"."
---

# improve

## Recording feedback (any time)

When the owner says the agent did something wrong or unlike them, write it at once, one file each, `notes/<YYYY-MM-DD>-feedback-<slug>.md`:

```
---
kind: feedback
status: open
---
# <what the agent did vs what the owner wanted, one line>

<the owner's words, verbatim; the session or run id if known>
```

Reply one line, in the owner's language: `จดแล้ว (feedback <n> ข้อ)` / `Noted (<n> feedback notes)`. Don't fix it on the spot unless the owner asks; the brief reminds them at 5 notes or after 14 days.

## Improving (on "improve")

Read `docs/design.md` first: its decisions hold unless the evidence below breaks one.

1. **Gather evidence.**
   - every open `kind: feedback` note;
   - `journal/` since the last improve commit (`git log --grep '^improve:' -1`): the owner's corrections anywhere ("ไม่ใช่", "ทำไม", "บอกแล้ว", "ลองเองหรือยัง");
   - `state/audit/index.md` (`bun twin.ts audit`): over-asking and corrections, counted;
   - `state/reflect/index.md` (`bun twin.ts sync reflect`): the last 14 days of misses already grouped by root cause, each group with a drafted change, the rule it breaks and the owner's words (for a send-back, as the twin relayed them), and the rules changed 14 or more days ago that are still broken. A model wrote the drafts: check each against its quotes, fold it into your own causes instead of copying it, and drop one the quotes do not carry. A rule listed as still broken moves up the ladder below or is deleted, never appended to;
   - `state/runs/index.md` and closed runs: worker outcomes the owner had to redo;
   - `state/*.log` for collector errors.
2. **Group** the evidence by root cause, not by symptom. Two or more items with one cause is one change.
3. **Route each cause** to the one place that fixes it:

   | cause | fix in |
   |---|---|
   | who the owner is, their tools, work, life, how they want help | `profile/mode/SKILL.md` (prose) and `profile/coverage.md` |
   | a rule about how to decide, talk or work | `profile/rules.json`: change the rule and its `why` (sessions load only the `rule` text, so it must stand alone; the story goes in `why`), set `source` to the feedback note and `confirmed` to today, keep every other rule; a rule the owner confirms again gets `confirmations` + 1 and `confirmed` today |
   | something the agent must never do | `profile/red-lines.json` |
   | how far the agent may act in a category | `profile/autonomy.json`, only on the owner's word, or one level down after a wrong call in that category |
   | wrong or missing data, brief noise, ranking | `collectors/*.ts`, `lib/brief.ts`, or `bun twin.ts profile collector.<name>=on|off` |
   | how the owner wants UI to look: a UI send-back or correction, in any project | `profile/taste.md`: add the dated quote under the section it fits, or a new numbered section when none does; a rule that holds in one project only goes to that project's `CLAUDE.md` |
   | a skill step that misled the agent | that skill's `SKILL.md` |
   | dispatch safety or worker behavior | `lib/contract.ts` or the gates in `lib/dispatch.ts` |

   **The ladder.** Before a cause becomes prose, try each rung in order and take the first that can catch it; the reflect draft names the rung it chose and why:
   1. **structure**: change the engine or the brief format so the mistake cannot be made (a brief line `parseBrief` refuses without, an ask that `parseAsks` gives an id);
   2. **check**: a gate in `lib/dispatch.ts` (`CHECKS`, `ledgerAsks`) or a hook that fails when it happens, whose message names what to do instead;
   3. **test**: a test in `test/` that fails on the mistake;
   4. **verifier**: a judgment call no check can decide becomes an ask every brief of that kind must carry (a line or `done` text in `KINDS`, `lib/briefs.ts`), which the independent verifier judges against evidence each run and sends back to the worker once when it fails;
   5. **prose**: `rules.json` or the mode, only for taste and judgment no rung above can hold.

   Prove a new check, test or verifier row on a real past miss before the commit: replay the miss as it happened (its brief, report or turn) and show it fails, then show it passes on work that was right; a check you have never seen fail proves nothing. A rule in `rules.json` may carry `enforced_by`, one string naming the check, test, hook or verifier ask that fails when it is skipped; missing means none. Setting or changing `enforced_by` also sets `confirmed` to today, so reflect judges the new enforcer only on misses after it. A rule enforced by nothing that reflect counts as missed again goes to the first rung above prose that can catch it in the next improve, never gets more words, and a rule whose mistake can no longer happen is deleted.

   Before adding a rule, read the rules and prose that cover the same ground. When the new one contradicts or narrows an old one, rewrite the old one in the same change (its `why` and `source` name the new evidence) instead of keeping both: a profile that argues with itself keeps the stale rule firing.

   Rules pile up unless each improve also takes some out. `state/audit/index.md`, under "Rules and mode size" ("กฎและขนาด mode"), has what to check:

   - **Size.** Past 80% of the budget every session loads (`bun twin.ts identity` prints both numbers), nothing goes in unless the same change takes as much out of the same part: a rule pays with a rule (merge two into one, or delete one), prose pays with prose from `profile/mode/SKILL.md`, starting with the longest section the index names. The plan names what comes out.
   - **Reach.** A rule that holds in one project only is that project's, not the owner's: put it in the project's `CLAUDE.md` through `dispatch` and keep it out of `rules.json`.
   - **Age.** A rule with no new evidence for 60 days, or with no date at all: ask the owner, one question per rule. Still true: `confirmations` + 1 and `confirmed` today. Not any more: delete it.
   - **Model habits.** A rule that exists because the model kept doing something, not because of who the owner is, gets `"about": "model"`. When the index says the main model changed and names rules to try again, list them in the plan and take each out for a week: delete it from `rules.json` and write `notes/<today>-retest-<rule id>.md`, `kind: todo`, `due` a week out, with the rule's JSON in the body. When the note comes due, put the rule back with `confirmed` today if the correction it answered shows up in `journal/` or the audit since, and close the note either way.
4. **Show the plan** before editing: one line per cause, the evidence count, the file it changes. One "go" ("ทำ"), then do all of it.
5. **Baseline is automatic.** The gate compares engine changes with HEAD's own result and measures HEAD itself when it has none, so there is nothing to run before editing. `bun twin.ts eval before` is optional: it runs the two fast fixtures twice on the current files, which makes HEAD's result firmer before a contract or dispatch change.
6. **Verify** each change on the real thing (`bun twin.ts identity` for the identity files, `bunx tsc --noEmit -p .`, `bun test`, `bun twin.ts sync <x>`, `bun twin.ts brief`), then `git add` everything the improve changed (the gate refuses while any file is unstaged or untracked, because it checks the files on disk) and run `bun twin.ts eval`: the fast layer, the same check the commit hook runs, about a minute. On Windows it takes 10 to 25 minutes: run it in the background and commit only after it has passed, because a command you wait for is cut off at 10 minutes, and skip the separate `bun test`, whose other files are not expected to pass there. Set the handled notes to `status: done` and commit with a subject starting `improve:` (`git commit --allow-empty` when only `profile/` changed); the hook reuses the result, so the commit is instant.
7. **The gate is a guardrail, not a score.** The commit hook blocks only what it can check for certain: a key rule missing from the contract, `bun test` failing, a fixture brief, a stored report or an identity file that no longer parses, a fast-fixture worker that does not finish twice, or hidden tests that fall below full twice where HEAD passed them fully. It never says better or worse, and neither do you: the single replay run it shows is too noisy to decide anything. When it refuses, tell the owner the one line it names, fix that, and run `bun twin.ts eval` again. Never bypass the hook.
   Whether an improve helped is answered by the audit's verdict for that round, under "After the changes" ("หลังการเปลี่ยนแปลง"): the share of handed-off runs the owner never had to touch again in the 7 days before and the 7 days after, ready once those 7 days have passed. Quote that line, not an eval score. "cannot be told from the normal swing" ("แยกไม่ออกจากความแกว่งปกติ") means the improve changed nothing that can be measured: say so, and do not call it better. On "worse" ("แย่ลง"), start from `bun twin.ts identity log` and `identity diff <version before the round>`, show the owner what each entry said before and after, with the round's engine commits, and take back only what they pick: `identity restore <version> <part>` for an entry or section, a revert for engine code.
8. If a change contradicts a decision in `docs/design.md`, record it there under "Changes since" with the evidence.

## Fixing one draft

"Improve: fix only …" (the web page's Fix this button) names one draft by its title. Do steps 1 to 8 for that draft only: find it in `state/reflect/proposals.json`, check it against its quotes, and leave the other drafts alone. End the commit message with one trailer line per key of that draft, `Fixed-miss: <key>`. The trailers close this draft and keep the others open; an `improve:` commit without them closes every draft.

"Improve: draft a fix for one repeated mistake" (Draft a fix) names a cause: read its lines in `state/reflect/tags.jsonl`, draft one change by the ladder above, show it, and land it only on the owner's yes, with a `Fixed-miss:` line per key of that cause. "Improve: handle only this feedback note" (Teach) names one note: do steps 1 to 8 for that note only, end the commit with `Fixed-miss: none` so the drafts stay open, and set the note to `status: done`.

## Measuring on demand

"eval", "is it broken", "วัดผล", "พังไหม": run `bun twin.ts eval` and relay its lines as they are. "is it better", "is it worse", "ดีขึ้นไหม", "แย่ลงไหม": answer from the audit's main number (`bun twin.ts sync audit`, then `state/audit/index.md`). "run the full eval", "รัน eval ชุดเต็ม", "วัดเต็ม": `bun twin.ts eval full`, which takes tens of minutes of the machine; run it only when the owner asks, and relay its few lines.
