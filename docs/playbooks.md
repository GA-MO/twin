# Playbooks

The order of work from idea to delivery, by kind of job. `idea` starts A, C and D; `dispatch` runs every build step; the owner's first message decides the kind. Decisions and measurements: `docs/plans/playbooks.md`.

| kind | what it is | starts in |
|---|---|---|
| A | the owner's own new product | `idea` |
| B | client or company work, after the contract | `dispatch` |
| C | the owner's own AI product | `idea` |
| D | an AI skill or AI tool others install | `idea` |
| E | a bug ticket | `dispatch`, no playbook |

A small change to something that exists (copy, a style, one screen) is a normal `dispatch` run: no playbook, no Shape, no flow list. A post shared with "use this in X?" is the `idea` สรุป, not a Shape.

## Shared core (A, B, C)

1. **Flow list.** Every flow the product has, each with acceptance criteria an agent can check by using it. The owner locks this list, not a long spec.
2. **Permissions table.** Role × data × action, before the data model, so the schema carries owner and tenant from the first migration.
3. **Walking skeleton.** The first run. One thin flow through UI → API → DB, deployed to staging (SIT for B, through what the project already has), with an auth stub, logs, error tracking, migrations in CI, and a performance budget of LCP ≤ 2.5 s and INP ≤ 200 ms. It is a `feature` run whose `เป้าหมาย` is the skeleton.
4. **One flow per run**, one run at a time in the list's order. Each builds one flow end to end: UI on mock data, then the OpenAPI diff the owner locks (`ล็อก`), the backend with a cross-tenant test, real data, and the verifier clicks it at 375 and 1280. The same commit updates the project's `docs/design.md`.
5. **Before UAT.** Real content, onboarding, analytics, a restore drill with its measured time written in the runbook, ASVS L1 (L2 when there is money or personal data).

### Who sets up CI and staging

The mode says infra is not ours unless asked. For the skeleton:

- **Own product (A, C).** The owner's go on the Flow list is the ask: it approves the skeleton's CI and staging for that new project only. Hosting and the accounts it needs are asked once in the Shape message; a paid account is the owner's call. Nothing outside that project's repo and its staging changes.
- **AI skill or tool (D).** The owner's go on the cases approves the repo's CI (tests, evals). There is no staging.
- **Client or company work (B).** Never touch infra. The skeleton deploys through the existing SIT pipeline and uses only the logging, error tracking and migration steps the project already has. What is missing is a gap for the PM in the intake message.

## A. Own new product

1. **Shape**, in one message, every item pre-filled with a recommended answer for the owner to correct: the problem and who has it, the users, one metric that says it works, Goals and Non-goals, the time budget (weeks before continue, cut or kill), cost to run, PDPA (what personal data, where it lives), the permissions table as a draft for the owner to correct, hosting when not obvious, and a one-page threat model only when there is money, personal data or AI.
2. **Validate.** A waitlist with a pass bar set before it goes out (for example 100 sign-ups in 2 weeks). A hosted form or a page on a site the owner already runs is enough; no new repo. Under the bar, stop.
3. **Spike** on real data: the one assumption that kills it, tested cheaply.
4. **Flow list**, locked by the owner. On go, the note gets `due:` the end of the time budget.
5. Shared core 3 to 5.
6. **Launch** to the waitlist.
7. At the end of the time budget: continue, cut or kill, with the metric.
8. Weekly upkeep.

## B. Client or company work

The work arrives after the contract. Never mention price, SOW, change requests, billing or warranty. A request outside the spec goes back to the PM as a question.

1. **Intake check** before building. Check the inputs and send every gap to the PM as one paste-ready message:
   - Figma covers every page, every state (loading, empty, error, disabled, long text) and every width (mobile, tablet, desktop). A missing state or width is listed, saying we design it in the Figma's language unless the designer will draw it; it does not hold the first run.
   - Acceptance criteria are clear.
   - Real content exists, or the date it arrives.
   - The backend contract, its owner and its date, when another team owns the API.
   - The SIT pipeline and env give what the work needs.

   Only a gap that changes what gets built (no API contract, no SIT, no acceptance criteria) holds the runs it touches.
2. **Flow list** from the Figma and the spec.
3. **Skeleton on SIT** through the existing pipeline.
4. One page or flow per run. The Figma is the acceptance criteria (`ui-figma`); micro-interaction is ours.
5. SIT is ours: integration and a dry run on legacy data.
6. UAT with evidence on the card.
7. Production by the company's process.
8. Technical handover (runbook, env, restore) when the company gives the project to the owner.

## C. AI product

A, plus:

- At the spike, an **eval set from real data** (real chats, real tickets). Every later change to the prompt, model or tools is gated on its pass rate.
- The threat model is mandatory: prompt injection, tool scope, what the model can read and write.
- A flag per model and per tool, so either can be switched off.

## D. AI skill or AI tool

A skill, plugin or CLI that other people install into their agent. Starts from `skill-template`. An npm package follows the same steps, its README examples as the cases.

1. **Cases first**, before SKILL.md: trigger prompts (should fire, should not, traps included) and behaviour cases with one pass criterion each. They are the flow list; the owner locks them. Validate here: does an existing skill or tool already do it.
2. **Spike**: a draft SKILL.md, every case run once, the baseline recorded.
3. Build until every behaviour case passes at least 2 of 3 runs and every trigger case passes. Rerun only the cases a change touched.
4. README with measured numbers (size, runtime, pass rates, and how each was measured), released with the template's `bun run release`. Anything published outside the machine (a public repo, a marketplace, a GitHub release, Pages) is asked first.

No backend, database, staging, server deploy or migration steps.

## E. Bug ticket

A repro test or recording → fix → SIT/UAT with evidence on the card. No playbook.
