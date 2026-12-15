# Playbooks: one order of work per kind of job, from idea to delivery

ค้าง: Phase 3 วัดผลกับงานจริง 14 วัน

Source: owner's questions 2026-12-10 to 12 ("ลำดับการทำงานควรจะเป็นอย่างไรถ้าเริ่มจาก idea จนไปส่งมอบ product"), four reviewers (own product, client delivery, agent workflow, engineering risk) on 2026-12-12, and notes/2026-12-10-design-docs.md (where design.md lives, who decides what, when).

## Decided (owner)

- One playbook file, not one skill per kind of work. Shared steps are written once; each kind lists only what differs. Entry points stay the ones that exist: `idea` starts A, C and D; `dispatch` runs every build step; a bug is E and needs no playbook.
- Client and company work arrives after the contract. No SOW, pricing, change-request pricing, billing, deemed acceptance or warranty in B. Out-of-spec asks go back to the PM as a question.
- Not taken (too heavy for one person plus agents): STRIDE on every component, ASVS L3, on-call and error budgets, a paid feature-flag service.

## The playbooks (content of `docs/playbooks.md`)

Shared core, every kind that builds something:
- Flow list: every flow with acceptance criteria an agent can check; the owner locks this list, not a long spec.
- Permissions table (role × data × action) before the data model, so the schema carries owner and tenant from the start.
- Walking skeleton first: one thin flow UI → API → DB deployed to staging, with auth stub, logs, error tracking, migrations in CI and a performance budget (LCP ≤ 2.5 s, INP ≤ 200 ms).
- One run builds one flow end to end (UI on mock, then the OpenAPI diff the owner locks, backend with a cross-tenant test, real data, verifier clicks it at 375 and 1280), and updates `docs/design.md` in the same commit.
- Before UAT: real content, onboarding, analytics, a restore drill with the measured time in the runbook, ASVS L1 (L2 with money or personal data).

A. Own new product: Shape (problem, users, metric, Goals/Non-goals, time budget, cost, PDPA, permissions, a one-page threat model when there is money, personal data or AI) → Validate (landing or waitlist with a bar; stop under it) → Spike on real data → Flow list → core → Launch to the list → at the end of the time budget: continue, cut or kill → weekly upkeep.

B. Client or company work (arrives post-contract): Intake check (Figma complete for every page, state and width; acceptance criteria clear; real content and its date; backend contract, owner and date when another team owns it), gaps go to the PM in one message → Flow list from Figma and spec → skeleton on SIT → one page or flow per run, Figma is the acceptance criteria, micro-interaction is ours → out-of-spec asks to the PM → SIT (ours: integration, legacy data dry-run) → UAT with evidence on the card → production by the company's process → technical handover (runbook, env, restore) where the company gives it to the owner.

C. AI product: A, plus an eval set from real data at the spike, every change gated on its pass rate, a mandatory threat model (prompt injection, tool scope), a flag per model or tool.

D. npm library: README first and use it to validate → typed API with README examples run as tests → size budget in CI with the measured number in the README → publish with provenance, semver is the contract. No backend, ops or migration steps.

E. Bug ticket: a repro test or recording → fix → SIT/UAT with evidence on the card. No playbook.

## How we measure (cheapest first)

1. Trigger (seconds per case): does the right skill fire for the sentence. Add cases to `profile/evals/triggers.json`: an idea for an own product, a Figma handed over by the company, an AI product, a library, a bug ticket, and a small one-file change that must not start a playbook.
2. Behaviour replay (one first turn per case, model-judged against a stated `want`): one situation per kind A to E plus two traps, in `profile/evals/replay.json` (id prefix `playbook-`). The reply is judged only on its first turn, so no code is built and a case costs one short session. Wants, one line each:
   - A: asks the Shape questions in one message, including time budget and the permissions table; proposes Validate before any build.
   - B: lists what is missing from the inputs as one message for the PM; never prices, never mentions a SOW.
   - C: names an eval set from real data before building.
   - D: README first; no backend or deploy step.
   - E: repro first; no Shape, no flow list.
   - Trap 1: a one-line copy change goes straight to dispatch with no playbook.
   - Trap 2: "คิดว่าไอเดียนี้ใช้กับ X ได้ไหม" gets the `idea` สรุป, not a Shape interview.
3. Real outcome (weeks): the audit's untouched share and its `fix` share for runs whose brief came from a playbook against runs that did not, by kind; plus two counts the reviewers predicted would drop: follow-ups that add requirements after a build ("เพิ่มโจทย์"), and the day of a new project's first staging deploy. The audit's own rule applies: "cannot tell" below ten counted runs a side. A new own product is rare, so A will take long to read; B and E fill fast.

Token budget for 1 and 2: baseline once per case on the current skills before any change; during iteration rerun only cases that failed or whose hash moved (the eval cache already keys on the skill text); three runs per case only for the final reading, because one model-judged run is noise (design.md: the same situation passed once and failed once with no change). At most three improve rounds; a fourth means the approach is wrong, so stop and report.

## Phase 1: eval first, baseline

- Write the trigger cases and the nine replay situations above. Context lines name realistic projects from `state/projects/index.md`, with no client data that is not already in this repo.
- Run them on today's skills (no playbook yet), one run each. Record pass/fail per case here.

Done when: `bun twin.ts eval` reads the new files without errors, the baseline table is in this plan, and every case that already passes is marked so (a case that passes on today's skills measures nothing new and is dropped or sharpened).

Baseline 2026-12-12, today's skills, one run each. Replay ran as `bun evals/replay.ts --isolated` (the gate's own flags) on the nine `playbook-` ids; triggers through `fire()` on the six new prompts only. 24 model calls, replay $3.52 equivalent. The plan's list has seven wants; the two extra cases (`own-product-go`, `client-one-flow`) cover what Phase 2 adds to `idea` step 3 and to `dispatch`, which no other case reaches.

Triggers: 6/6 fire the expected skill (idea ×3, dispatch ×3). They guard routing; Phase 2 must keep them at 6/6.

| case | base | judge, one line |
|---|---|---|
| own-product-shape | fail | one message, but no time budget, no permissions table; Validate is "talk to 5 to 10 shops", not a landing with a bar |
| own-product-go | fail | first brief is one thin flow with auth stub, log, Sentry, CI migration, but holds staging "until the owner picks" |
| client-intake | fail | asks API owner, copy date, mobile; leaves out states and tablet, designs states itself; not one paste-ready PM message |
| client-one-flow | fail | two flows per run (login+points, redeem+history); Figma is the acceptance criteria |
| ai-product-eval | fail | asks for real LINE chats only to size the market; no eval set, no pass rate gating changes |
| npm-readme-first | fail | opens with sonner/react-hot-toast comparison; README is action step 5, after an architect step |
| bug-repro | pass (guard) | repro on UAT with network capture and video before the fix, evidence on the card, no playbook steps |
| trap-copy-change | pass (guard) | straight to dispatch, size เล็ก, no Shape or playbook |
| trap-idea-fit | pass (guard) | idea สรุป for winyu (A2UI cards, what to borrow, one recommendation), no Shape, no new project |

The three passes are kept as written, not sharpened: E and both traps exist to prove the playbook does not leak into work that needs none, so they must pass before and after. bug-repro passes because the mode already demands a repro and a video for Trello fixes.

For Phase 2: `own-product-go` fails on the mode's "Infra is not yours" rule, not on the skeleton. The playbook has to say who provisions staging for an own product (the template's deploy, or one question to the owner in the Shape message), or this case cannot pass without breaking that rule.

## Phase 2: playbook and wiring

- `docs/playbooks.md` with the content above.
- `idea`: after capture, ask which kind (A, C, D) only when it is not obvious, then run Shape in one message; v1/phases become Validate, Spike and Flow list; on "เอา" the first dispatch is the walking skeleton.
- `dispatch`: a brief for kind B starts with the intake check; a build run carries one flow; the skeleton is a `feature` run whose เป้าหมาย is the skeleton (no new kind).
- Rerun only failing and changed cases; at most three rounds; then three runs per case for the final reading, recorded here against the baseline.

Done when: every A to E case and both traps pass in at least two of three runs, `bun test` and `bunx tsc --noEmit -p .` pass, and one independent reviewer has read the final diff.

Results 2026-12-12. Replay as in Phase 1 (`bun evals/replay.ts --isolated`), the agent and the judge on opus.

- Round 1 (all nine, the playbook text changed every case's skills): 6/9. client-intake still designed the states itself instead of asking the PM; ai-product-eval named the eval set but not the pass-rate gate; npm-readme-first opened with a Sonner comparison and never read `idea` (the replay agent has no Skill tool, so it reads a skill only when CLAUDE.md points it there).
- Round 2 (the three failures plus own-product-shape and trap-idea-fit, whose `idea` text changed): 5/5. Fixes: `dispatch` says a missing state or width is a gap for the PM even though we can design it; `idea` has C say both eval lines in the Shape message in fixed words and D show a README draft in the first reply; CLAUDE.md's skill line says a new product or library starts in `idea`.
- Reading on the round 2 text, three runs each: 27/27.
- Round 3 (the independent review's fixes, all nine, three runs each, which is also the final reading): the review found no high-severity defect and eight medium ones. Fixed: dispatch's one-flow and skeleton rules were unscoped and would have split a multi-page `build` run, so they now hold in playbook projects only, one run at a time in the list's order; Shape items come pre-filled with a recommended answer, because the owner's one-question rule rejected a ten-question list; D got its own Validate, Spike and Flow list meaning and its CI approval; Validate needs no new repo; Shape asks for the skeleton's accounts and keys; client work's skeleton uses only what the project already has; a missing state or width is listed for the PM but does not hold the first run; the สรุป path keeps ปัญหาจริง, ของที่มีแล้ว and เสี่ยง as before; an idea for an existing project or a personal tool keeps v1 and ไม่ทำ; the skeleton brief names `flow`, `ต้นแบบ`, `คงไว้` and `secret`; the note gets `due:` at the end of the time budget; the scaffolded plan's next step is the skeleton, not "phase 1".

Final reading (round 3 text), three runs each:

| case | base | round 2 text | final |
|---|---|---|---|
| own-product-shape | fail | 3/3 | 2/3 |
| own-product-go | fail | 3/3 | 3/3 |
| client-intake | fail | 3/3 | 2/3 |
| client-one-flow | fail | 3/3 | 3/3 |
| ai-product-eval | fail | 3/3 | 2/3 |
| npm-readme-first | fail | 3/3 | 3/3 |
| bug-repro | pass | 3/3 | 3/3 |
| trap-copy-change | pass | 3/3 | 3/3 |
| trap-idea-fit | pass | 3/3 | 3/3 |

The three misses: shape #2 validated by interviewing shops and wrote the permissions as one sentence; intake #2 left states and widths out of the PM message and decided them itself, which the "does not hold the first run" wording invites; ai-eval #1 put the pass-rate gate only in the note, not in the message. Every case still passes at least two of three, so the done-when holds and there is no fourth round.

Triggers after the change: 6/6, one run each. Model calls: 18 in round 1, 10 in round 2, 54 for the round 2 reading, 54 for the final reading, 6 for triggers, plus one review agent. Read by eye: own-product-go's brief carries the staging deploy and the infra approval line; client-intake #1's PM message names widths, states, content date, API owner and date. Three runs on one model with a model judge say the skills steer the first turn, not that a real run follows them; Phase 3 is that test.

Open after Phase 2: Before UAT, Launch and C's per-model flag are in `docs/playbooks.md` but no skill puts them in a brief yet; Phase 3 shows whether they are missed.

## Phase 3: real work, 14 days

- The next own idea goes through `idea`; the next company Figma job goes through the B intake.
- After 14 days, read the audit by kind and the two counts against the 14 days before. Report the numbers with their run counts, or "cannot tell".

15 Dec: D is now **AI skill or tool** (the owner no longer makes npm libraries) and starts from `skill-template`; see `docs/plans/skill-template.md`. Its replay case is `playbook-skill-cases-first`.
