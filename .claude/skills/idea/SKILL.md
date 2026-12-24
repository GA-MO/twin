---
name: idea
description: Capture an idea, think it through the way the owner would, and turn it into a new project when they say go. Use for "มีไอเดีย…", a link or post someone shared, an inbox item, "สร้างโปรเจกต์จากไอเดียนี้".
---

# idea

## 1. Capture first

Before any thinking, write `notes/<YYYY-MM-DD>-<slug>.md`:

```
---
kind: idea
status: open
source: <url, or notes-inbox:<id> for an inbox item (id from state/inbox/*.md)>
---
# <one-line idea>

<the owner's words / the post text>
```

When the owner decides something about it later, add a line to its `## Story` (`docs/owner-files.md`).

The idea now survives a dead session, and an inbox item marked with `source: notes-inbox:<id>` stops showing as new.

## 2. Think it through

Judge it the way `<name>-mode` says the owner decides. When only a link is given, read it: with a browser (`capabilities.browser` in `profile/twin.json`: the `baton` skill, or Claude in Chrome) for pages behind a login, WebFetch for public ones. Then edit the same note in place (status `thinking`) with these sections, short, headings in the owner's language (Thai in brackets):

- **The real problem** (ปัญหาจริง): whose pain, and what they do today. Push back if the idea is a weak copy of something that exists.
- **What exists already** (ของที่มีแล้ว): grep `state/projects/index.md`, `notes/` and `journal/` for work that already solves part of it. Name each related note with one line on how it relates.
- **The risk** (เสี่ยง): the one assumption that kills it if wrong, and the cheapest test.

Every reply ends with one recommendation.

Most shared posts are not a new project but "what do you think, can we use it in X". Then skip everything below, and write **Verdict** (สรุป) instead: the verdict in one or two lines, what is worth borrowing and what is not, with `project: <X>` in the frontmatter. Set status `done` once the borrowing is decided, or `dropped`. The next time the same idea comes around, this note is the answer and nothing is read again.

An idea for a project that exists, or a tool only the owner will use, is not a product: write **v1** (the smallest version worth using) and **Not doing** (ไม่ทำ), then offer it through `dispatch`, or step 3 for a new repo. No Shape.

A new product follows `docs/playbooks.md`. Decide its kind; ask only when it is unclear: **A** own product · **C** own AI product (the model does the core job) · **D** an AI skill or AI tool others install (an npm package counts).

**Shape** (A and C) is ONE message with every item pre-filled with your recommended answer, so the owner corrects only what is wrong instead of answering a list: the problem and who has it, the users, one metric that says it works, Goals and Non-goals, the **time budget** (weeks before continue, cut or kill), cost to run, PDPA (what personal data, where), a draft **permissions table** (role × data × action), hosting and the accounts the skeleton needs (a paid one is the owner's call), and a one-page threat model only when there is money, personal data or AI.

C adds two lines, in these words: an **eval set from real data** (real chats, real tickets) is collected at the spike, before any build; and **no change to prompt, model or tools ships unless its pass rate on that set holds**. The threat model (prompt injection, tool scope) is required.

D has no Shape: the first reply is the **cases**, before SKILL.md, code or repo: trigger prompts (should fire, should not, one trap) and behaviour cases with one pass criterion each, plus the one-line install and usage the README will open with. They validate the idea: does the usage read right, does an existing skill or tool already do it. No backend, database, staging or server deploy, ever.

Never offer to build or dispatch before these, recorded in the note:

1. **Validate**: a waitlist with a pass bar set before it goes out (e.g. 100 sign-ups in 2 weeks). A hosted form or a page on a site the owner already runs is enough; no new repo. Under the bar, stop. D: the owner approves the cases.
2. **Spike** on real data: the killing assumption, tested cheaply. C builds its eval set here. D: after the owner locks the cases, never while they read them: a draft SKILL.md with every case run once, the baseline recorded.
3. **Flow list**: every flow with acceptance criteria an agent can check; the owner locks it. D: the locked cases are the list.

## 3. Start the project (on "go" / "build it" / "เอา" / "สร้างเลย")

Needs `devRoot` and a template repo in it (a folder whose name contains `template`; `bun twin.ts new` with no args lists them). D starts from `skill-template`. Ask once, in one line: `สร้าง repo บน GitHub private ด้วยไหม` / `Create a private GitHub repo too?` (a write to the owner's account; CI and staging need a remote, so recommend yes), plus hosting if Shape left it open. Then:

```bash
bun twin.ts new <template> <name> --idea notes/<file> [--github]
```

Set the note's frontmatter to `status: started`, `project: <name>`, and `due:` the last day of the time budget, so `daily` raises the continue, cut or kill call.

The first `dispatch` is the **walking skeleton**: `title:` its short English name, `kind: feature`, `goal:` the skeleton, `flow:` the first flow of the locked list, thin, through UI → API → DB, deployed to staging, with an auth stub, logs, error tracking, migrations in CI, and LCP ≤ 2.5 s, INP ≤ 200 ms; `match: none: new project`; `keep:` the template's own checks still pass; `secret:` the hosting and error-tracking keys. The owner's go on the Flow list approves CI and staging for this new project only; say so in the brief, so the worker does not stop on an infra rule. D has no skeleton: its first run builds the skill until every behaviour case passes at least 2 of 3 runs and every trigger case passes, with the template's evals; the go on the cases approves it. Publishing (public repo, marketplace, release) is asked first.

After the skeleton, one flow per run, in the list's order.
