---
name: dispatch
description: Send work into another project, run by a headless worker in that project's worktree, and carry it to done. Use when the owner asks to fix, build, or continue something in a project ("ไปแก้ X ใน Y", "ทำ phase 2 ของ Y", "ถึงไหนแล้ว", "ok push", "ship uat", "ปิดงาน").
---

# dispatch

This agent never edits another project itself (the guard hook denies it). A worker does: `claude -p` in `<repo>/.claude/worktrees/<name>-<slug>` on branch `<name>/<slug>` from `origin/develop` (else the default branch), with the project's CLAUDE.md and skills, `<name>-mode` from the import in `~/.claude/CLAUDE.md` (global scope), the worker contract (`lib/contract.ts`), its own port in `$TWIN_PORT`, and push limited at the git level: the worker pushes its own `<name>/<slug>` branch itself; any other branch (develop, uat, sit, main) and deleting a remote branch wait for the push gate.

The method layer is optional. With pstack installed the contract points the worker at poteto-mode's playbooks; without it the contract carries a short set of method rules. Nothing else changes.

A project name resolves inside `devRoot` from `profile/twin.json`. With no `devRoot`, pass the repo's full path.

## 1. Brief (read before you write)

Read `state/projects/<name>.md` (its open notes are the owner's feedback, decisions and todos for this project: what they say must stay goes in `keep`, what they decided goes in the brief as decided), the project's `CLAUDE.md`, its plan file if the ask names a phase, and the files the ask obviously touches. Note where the project says finished work lands (fast-forward main, or develop then uat): that target is what the push gate asks about. Then write the brief in the language the owner writes to you in this conversation, one sentence per line, with `[guess]` (`[เดา]` in Thai) right after anything guessed. The worker answers in the brief's language, so a Thai brief for an owner who writes English comes back to them in Thai. Everything you send a run later (a followup, an answer, a pick) is in that language too.

The lines have English names. An owner who writes Thai gets the Thai names instead, all of them; any other owner gets the English names with their own language after the colon:

| English | Thai | English | Thai | English | Thai |
|---|---|---|---|---|---|
| kind | ชนิด | symptom | อาการ | current | ของเดิม |
| size | ขนาด | seen at | ทำซ้ำที่ | style | แนว |
| goal | เป้าหมาย | keep | คงไว้ | measure | วัด |
| reference | อ้างอิง | users | คนใช้ | question | คำถาม |
| never | ห้าม | design | แบบ | from | จาก |
| done when | เสร็จเมื่อ | match | ต้นแบบ | to | ไป |
| lands in | ลงที่ | lock | ล็อก | before starting | ก่อนเริ่ม |

Sizes: small เล็ก, medium กลาง, large ใหญ่. `none: <why>` is `ไม่มี: <why>`. `title`, `flow`, `spec`, `secret` and the kinds are the same in both. The rest of this skill uses the English names. Its Thai phrases in quotes or backticks are examples of what a Thai owner says and hears: say the same thing in the owner's language.

title: <the job's name in plain English, up to 60 characters: what the owner gets, not how; it is the name on every page of the web app>
kind: <bug | ui | ui-figma | ui-redo | ui-vibe | feature | design | build | plan | release | deps | ci | feel>
size: <small | medium | large: how much review the worker runs, per the contract's Size>
goal: <what the owner can do afterwards>
reference: <real paths / issue / plan>
never: <files not to touch, deps not to add>
done when: <what someone does and sees, checked by the worker on the real thing; one checkable result per item, items separated by " · ", results only, never repro steps>
lands in: <where finished work lands per the project's CLAUDE.md: push branch only / ff develop / ff main and push>
<plus the lines the kind needs>

No blank line inside the header: `dispatch` reads lines only up to the first blank line, and anything after it is context for the worker, never a header line.

Each kind adds its own lines and its own meaning of `done when`; `KINDS` in `lib/briefs.ts` is the one table (bug needs `symptom`, `seen at` and `keep`, ui needs `users`, `design`, `match` and `keep`, and so on). `dispatch` refuses a brief whose kind is missing or whose lines are empty, and its error names the missing lines and what `done when` means for that kind. The brief carries what, who, what stays, and limits, never method.

A worker that needs a secret (an API key the product calls) gets it through a `secret: <name>[, <name>]` line. The owner stores it once with `bun twin.ts secret <name>`; at each turn start it is exported as `<NAME>` (dashes to underscores). The worker's own secret-store reads are denied, so never tell it to read one. A run that needs a key it was not dispatched with gets it from its next turn on through `bun twin.ts followup <id> --secret <name>[,<name>] "<message>"`; never dispatch a second run just to add a key, since the first run's question and worktree are then left behind.

Pick the size by the change you expect, not by the project: one file with a direct check is small even in a big repo; a release or anything others install or buy is large even when the diff is small.

Pick the kind by what the owner will judge, not by the files touched: a ticket that changes a screen is `ui` even when it is one line of CSS; a test that fails on CI while the product works is `ci`; a motion that "ไม่ลื่น" is `feel`. UI work has five kinds, by what the result is held against: a client's Figma is `ui-figma`; reworking an existing screen's UX on its own CI and design system is `ui-redo` (`design` is the mock the owner approved, `current` the version in use); the owner's own product with no design is `ui-vibe` (`style` names the references they like); a small ticket on a page that exists is `ui`; brand, marketing, motion and film are `feel`. A direction not yet settled is `design`, stills first.

Company or client work that starts new pages or a feature from a Figma or spec (kind B in `docs/playbooks.md`) starts with the intake check: Figma covers every page, every state (loading, empty, error, disabled, long text) and every width (mobile, tablet, desktop); acceptance criteria are clear; real content exists or has a date; when another team owns the API, its contract, owner and date; the SIT pipeline and env give what the work needs. Every gap goes to the PM as ONE paste-ready message for the owner to forward. A missing state or width is listed too, saying we design it in the Figma's language unless the designer will draw it; that gap does not hold the first run. Only a gap that would change what gets built (no API contract, no SIT, no acceptance criteria) holds the runs it touches. Never mention price, SOW, change requests or billing; a request outside the spec goes back to the PM as a question.

In a playbook project (A, B or C in `docs/playbooks.md`), a build run carries one flow or one page, one run at a time in the locked list's order: a list of four is four runs, never one. Each flow brief's `done when` carries the flow's acceptance criteria and, when it adds an API, the locked OpenAPI diff and another tenant's data refused. A new playbook project's first run is the walking skeleton described there: `kind: feature` whose `goal` is the skeleton. An own product's skeleton brief says the owner's go on the Flow list approves its CI and staging. Client work never touches infra: the skeleton deploys through the existing SIT pipeline and uses only the logging, error tracking and migration steps the project already has, and a project that already deploys to SIT starts with the first flow. A page built from the client's Figma is `ui-figma`, whose Figma is the acceptance criteria.

`done when` names an action and its visible result, never only an artifact. `keep` names what already works and must still work after. `users` names who reads the result and in which language. Everything the owner said is already good (in this message or an earlier one about the same screen) goes in `keep`, one item each, so the worker cannot change it while fixing the complaint.

`match` (ui, ui-redo, ui-vibe, feature) names the existing pages and components the work must match or reuse, separated by " · ": grep the project for the component that already does the job (a select, a gallery, a status badge, the single-item version of the same page) and name its path, or the page's route. Each becomes a `c` ask. Only when nothing in the project is alike, write `match: none: <why>`.

`design` that the owner approved as stills or a mock is a path or URL, never your retelling of it: copy the files into `notes/<YYYY-MM-DD>-<slug>/` first (a scratchpad or a worktree's `.twin-scratch/` is gone after the session or the close), then name that folder or the files (a `notes/…` path resolves to this repo; quote a path that has spaces). A `design` with paths becomes an `m` ask the verifier checks element by element against the files. A Figma link needs its frames exported into that folder too, since a worker has no Figma connection. `ui-redo` and `ui-figma` refuse a `design` with no path or URL, and every kind refuses one that names a mock in words only.

`lock` names the parts that cost a second run to redo, separated by " · ": a screen's layout direction, a data shape, an API contract, a schema, a flow the client sees. Ask of each part: if the owner rejects it after the build, is it a restyle (free: colour, copy, spacing, so leave it out and let the worker decide) or a rebuild (lock it)? A part the owner already approved carries its still after ` = ` (a `notes/…` path, as with `design`) and becomes an `l` ask. While any part is unapproved, the run's first turn changes no tracked file: the worker makes 2 to 4 variants per part and ends with needs-input, and the engine sends back a turn that built anyway. `design`, `plan`, `release`, `deps` and `ci` refuse the line. Leave it out when nothing is costly to undo, or when `design` already settles the screen.

`seen at` (bug) names where the owner saw it: the environment (SIT, UAT, the phone, a local command) and, for a page, Chrome through Baton. It becomes an `r` ask whose evidence must come from there.

UI clicks need no line in the brief: a turn that changed UI files and reports `done` with no clicks gets one more turn queued automatically to click them, before `wait` returns. The same holds for the design check on `ui-figma` and `ui-redo`: name in `design` every frame, tab and modal it covers, and the screens in the same menu group that share them; a turn that changed UI with no `design` rows gets a turn queued for an independent design reviewer to compare every frame. Work that touches files a running run already changes goes to that run as a followup, never to a second run.

Send it without waiting (step 2) unless either holds:

- a `[guess]` that, if wrong, means redoing most of the work. Ask that one question.
- the work touches a red line or a category whose autonomy step in `<name>-mode` is below 3.

When you stop, print the brief and end with this line in the owner's language, flush left: `ตอบ "ทำ" หรือแก้บรรทัดที่ผิด` / `Reply "go", or correct a line`

## 2. Send

```bash
bun twin.ts dispatch <project> <slug> <<'EOF'
<the brief>
EOF
```

`<slug>`: short kebab-case English for the change (`checkout-ios`). A run made only to measure the agent (an eval or an A/B of skills, not work the owner wants) takes a slug starting with `eval-`, so the audit leaves it out of the owner's numbers. Then immediately start `bun twin.ts wait <id>` with `run_in_background: true` and reply `ส่งแล้ว <id> · จะแจ้งเมื่อเสร็จ` / `Sent <id> · I will tell you when it is done`, then the brief as sent. Keep talking with the owner about other things meanwhile.

## 3. Relay

When the background wait returns, first answer anything the owner asked since your last reply, then relay the report in a few lines. `wait` and `runs` print it in the brief's language; the Thai line names here have these English ones: `ทีละข้อ` Item by item, `ตรวจอิสระ` Independent check, `กำลังตรวจอิสระ` Independent check running, `กดแล้ว` Clicked, `ลองแล้ว` Tried, `รีวิว` Review, `ตามแบบ` Against the design, `ภาพเทียบ` side by side, `ไม่ตรงแบบ` Differs from the design, `ทำตามแบบไม่ได้` Cannot follow the design, `ล็อก … รอเจ้าของเลือก` Lock … waits for the owner to pick. Say: outcome, what was done, `ทีละข้อ` as the checklist of the brief's asks (every line that is not pass, as written, with its evidence; never say the work passes while one is not pass), the `ตรวจอิสระ` line and every line under it as written (`twin wait` waits a few minutes for it; if it still says `กำลังตรวจอิสระ`, say so and relay it later from `bun twin.ts runs <id>`; it is a fresh read-only verifier's verdict, so never call the work passed while it shows a fail. A fail shown here has already gone back to the worker once, except after an approval: read the worker's answer in that ask's evidence before you send anything, and send a followup only when it is a real problem, saying what the worker's answer missed), what was verified, clicked (`กดแล้ว`) and tried (`ลองแล้ว`), review rounds and any important finding left open (`รีวิว`), commits, what is pending, and the worker's ideas. On a `ui-figma` or `ui-redo` run, before relaying `done`: open the real page yourself (Baton), look at the `ภาพเทียบ` stills of the rows marked same and at any tab or modal the rows do not name, and send a `--fix` followup for what is off instead of relaying. Then relay `ตามแบบ` and every `ไม่ตรงแบบ` and `ทำตามแบบไม่ได้` line as written, one line each; never summarise them away or say "ตามแบบ" over them. You check the reviewer's rows by eye; you do not redo the comparison. The worker never opens a PR or MR: when the project uses them, open it yourself after the push gate is approved. Then one line for the decision the outcome needs:

| outcome | ask |
|---|---|
| needs-approval (push) | `เข้า <target ตาม CLAUDE.md ของ project> ไหม` / `Land it in <the target its CLAUDE.md names>?` (the branch itself is already pushed) |
| needs-input with `ล็อก … รอเจ้าของเลือก` | open every option's still in Baton for the owner (handOff), then one line per part: `<part>: A <why> · B <why> เอาแบบไหน` |
| needs-input | the worker's question, verbatim |
| blocked | what blocked it and your recommendation |
| done | `ship ไหม หรือปิดงาน` / `Ship it, or close the job?` |

`ถึงไหนแล้ว` / "where are we" → `bun twin.ts runs`, then answer as a checklist of the brief's steps: ✓ only for a step you saw on the real thing (the SHA on the remote branch, the pipeline, the ticket or card itself), in progress, not reached yet. Quote the worker's last words as they are; never turn them into a step.

A finished turn of a run this session dispatched stays off the owner's band for ten minutes, shown as in progress, so you decide first: send the followup yourself when the owner's autonomy lets you or they said to decide for them, and ask the owner only what is theirs. When deciding takes longer (checking a pipeline, a page, another run), `bun twin.ts handle <id> "<what you are doing>"` keeps it off the band until its next turn or two hours.

A run belongs to the session that dispatched it. The brief and `runs` list another session's runs as `another session` (`session อื่น`), and `followup` or `close` on one is refused while that session is still open: say which session has it and that it continues there, and add `--take` only when the owner asks to take it over here. A run whose session has closed is no one's: the next followup from here takes it without asking. The status band's buttons are carried out by the repo's UserPromptSubmit hook (`bun twin.ts band-hook`) before you see them, and it says so in context: "Answer for <id>: <text>" and "Take <id> into this session and answer: <text>" send `<text>` as the run's followup; "ok <gates> <id>" and "Take <id> into this session and approve <gates>" send the approve followup for those gates; "Take <id> into this session" takes the run. Never send any of them again, even when you had already decided the point yourself: start the background `wait` and confirm. Only when the hook's context says it failed, handle that error. When such a message arrives with no hook context about that run (a session opened before the hook existed, a hook that timed out), check `bun twin.ts runs`: if the run shows no new turn or queued followup, do the action yourself. A message that says the owner answered run `<id>` on the web page comes from the band, once per answer: the worker already has that answer, so never send it again. Start the background `wait`, drop any question you still have open about that run, and carry on with the steps you had promised for it, as far as the answer allows: "ผ่าน" to a result is a go-ahead for the landing you asked about, not for production. A project whose landing steps need more than "carry on with the steps that waited for this gate" gets them in your next followup.

## 4. Follow up

| owner says | run (then background `wait` again) |
|---|---|
| ใช้ได้ / ผ่าน / looks good, after followups changed the work | `bun twin.ts followup <id> --owner "Wrap up: the owner accepted the result. Review everything since the last review, fix bugs only, change nothing the owner sees, then report."` (on a run with a Thai brief it must start with `เก็บงาน:` and be in Thai: the worker reviews only on the word its contract names), then ask the push question with the review result. Followups that iterate on feedback run no reviewer, so this is the one review before landing |
| picks a locked part's option (เอา B, A + แถบของ C) | `bun twin.ts followup <id> --pick l1=B "<their words>"` (`l1=A+C` for a mix, one `--pick` per part). The engine keeps the picked stills in the run and makes each an `l` ask the verifier checks; a part still unpicked keeps the run in lock-first |
| ok push / push เลย / เข้า main / `Land <id> in <branch>` / `ship <uat, sit, sit-2 or staging> <id>` | `bun twin.ts followup <id> --approve push "<the project's landing steps from its CLAUDE.md>, then report the SHA"`, up to the branch they named and no further: a run not yet in develop goes to develop before uat or sit, and never on to main from a `develop` or `ship` order. Any branch other than develop, uat, sit, sit-2 and staging (main, master, production, whatever the button or the web page's "land it in <branch>" names) goes to a worker only when the project's CLAUDE.md says its work lands there and nothing releases from it: read the CI files and any hosting config. A deploy, or no way to tell (a host can deploy from its own dashboard): send nothing, say what a push there would release, and do it with the owner in this session. Send Wrap up first if the turns since the last review changed code |
| the result is wrong or not what they wanted (ยังเพี้ยน, ไม่ใช่แบบนี้, ทำใหม่) | `bun twin.ts followup <id> --fix "<their words>"`. The flag is how the audit knows the run was sent back; without it the audit guesses from the words |
| answer to a question / more work | `bun twin.ts followup <id> "<their words>"` |
| a correction to how the worker works | `bun twin.ts followup <id> "<their words>. Make this mistake impossible to repeat: take the strongest that works, code structure > type > a lint or CI check whose error says how to fix it > a test. Prove the check fails on the wrong code. Only when no check can hold it, write it in the project's CLAUDE.md. Commit it with this work."`. A rule in CLAUDE.md is the weakest layer: workers forget it, a failing check they cannot |
| ปิดงาน / close it | `bun twin.ts close <id>` (refuses with unpushed commits; `--discard` only if the owner says to throw it away, ทิ้ง) |

When a run's work lands, add a line to the `## Story` of the note it served, with the commit, tick its step, and set the note to `status: done` in the same turn when nothing is left in it; an open note with a due date is what makes `daily` draft a plan for it.

A run whose branch is already merged into develop/uat/sit/main can be closed without asking; `bun twin.ts daily` also closes those every morning.

When a followup or a close carries out what the owner said or picked, add `--owner` right after the command (`followup <id> --owner "…"`). Leave it out when you decided for them. The Growth page counts every followup without it as a decision you made for the owner.

A followup sent while the worker is still running is queued and starts the moment the current turn ends. To change direction now, `close --stop` is the only interrupt.

Approval holds for that one turn only. Production is not a gate and cannot be approved through dispatch: the owner deploys production from their own session.

## Rules

- One run per project change. At most `maxRuns` running at once, 3 unless the owner set it (`bun twin.ts profile maxRuns=<1-20>`); the CLI refuses more and its error says how to raise it.
- Three followups sent to fix the same problem in one run and it is still wrong: send no fourth fix. The approach is the problem: say what premise the fixes shared, then send one followup that changes the approach, or ask the owner when the approach is theirs to choose. A worker that stopped after its review rounds with an important finding open has already replaced its approach at least once: name the premise its approaches shared, or cut the ask, before you send it on.
- Verification skills: `state/verify/index.md` lists each project that gets ui, bug, feature, feel or ci runs, with its `.claude/skills/verify/` skill or its absence. A project with 3 or more such runs and no skill (the brief says so), or a worker that reports it had to work out how to launch the app: offer the owner one `build` run whose `goal` is that skill, made with pstack's create-verification-skill and proven end to end once. A skill the brief marks behind the code: send one run that runs maintain-verification-skill on it (corrections to the skill only, never product code; a product regression it finds is reported, not fixed). Once the skill exists, the contract makes every driven run use it.
- Never open the worktree and edit files yourself. To take over by hand, give the owner the `takeover:` line from `runs`.
