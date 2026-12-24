# Notes: one shape for every kind of work

ค้าง: -

All three phases were built on 24 Dec 2026.

Owner, 24 Dec: "note มันควรทำได้มากกว่าเก็บเฉยๆไหมอะไรจะมีประโยชน์กับ ai และ คนก็ดูง่ายด้วย" → "ต้องออกแบบ note ให้ใช้ได้หลายๆงานไม่ใช่แค่ coding" → "ใส่ plan".

Approved direction, as stills over the live page (local only, never committed): `notes/2026-12-22-twin-web/note-path/`: `note.png` and `list.png` (release stages), `kinds.png` (five kinds of work), `parts.png` (what the page cannot show today), `written-seen.png` (the file beside the page).

## Evidence

Measured on the owner's 198 notes, 24 Dec.

- A note is ten kinds of thing, sorted roughly by title and kind: rules and decisions 55, pictures and reference 28, a task 27, a list of items 24, ideas 14, waiting on someone 13, research 13, a choice between options 12, an incident 7, a schedule or series 5. Release stages alone would serve a small share.
- What happened is already written, in many forms: 109 dated headings, 30 dated paragraphs, 29 bullets with a Thai date, 11 with an ISO date. A person has to read the whole note to learn where it stands.
- The page shows a job on a note only while the job is open. 52 of 263 briefs name a note in their head, so jobs alone cannot tell a note's history. 57 notes hold a real commit of their project.
- 42 references between notes exist and none points nowhere, but none can be pressed.
- The page drops pictures placed in the text, shows a diagram as code, and does not open HTML, PDF or CSV. 28 notes name such a file.
- Nothing checks a note when it is written. `write_note` checks the file name only, and a broken note shows as a count in the next brief.

## The shape

Every part is optional. A note without them looks as it does today.

```
---
kind: todo
status: open
project: shop
waiting: Client, 2026-12-04
next: Draft a reminder
---
# Collect the payment for the new page

The bill is out, the money is not in.

## Steps
- [x] Invoice sent · 4 Dec
- [ ] Paid · not by 18 Dec

## Story
- 2026-12-18 Not paid yet · owner confirmed
- 2026-12-04 Bill sent with the PDF · emailed
```

| Written | Seen |
|---|---|
| `waiting: <who>, <date>` | "Waiting for Client, 20 days." `owner` reads "Waiting for you." |
| first paragraph | the rest of that line |
| `next: <label>` | one button that opens Claude with the note and that step |
| `## Steps`, up to 5 | a line of dots |
| `## Steps`, 6 or more | a bar with "3 of 11", then the list |
| `- [ ] ~~name~~` | cut from the work, not counted |
| `## Story`, newest first, `- <date> <what> · <who or how>` | the rows of what happened |
| a commit at the end of a Story line | the release stage (Phase 2) |
| `## Options` | pictures side by side, the picked one marked (Phase 3) |
| everything else | the text, as today |

Two new fields, `waiting` and `next`. The rest is plain markdown that reads well in any editor and that an agent edits without a tool. The three headings are fixed English words, since the code looks for them; no note uses them today, so no old note changes by accident. What is under them is in the owner's language.

A trip or a class timetable is Steps plus text. The day tabs in `kind-trip.png` are left out: one note of 198 needs them.

## No skill for writing notes

A skill loads when something calls it, and notes are written in the middle of other work: six skills, dispatch, `write_note` and any chat. Two things replace it.

- The format, short, in `CLAUDE.md`, which every session in this repo loads. Examples stay in `docs/owner-files.md`.
- A check at the moment of writing, which tells the agent what to fix while it still has the context.

## Phase 1: the format, the check, and the page that reads them

Built 24 Dec. What differs from the text below:
- 20 of the open notes were filled in, not 28. The others had nobody to wait for, no steps, or were being worked on.
- A missing attachment is not reported, only a missing note: owners delete videos on purpose and the note keeps the name.
- The check reads `## Steps` alone, so the two finished notes with open boxes elsewhere are left as they were.
- `write_note` still writes a note whose only fault is a link to a note that is not there yet, and says so.
- Attachments of a note with parts sit under "Read the whole note". A note that waits for a choice leaves the parts out until Phase 3, so its pictures show first.

**Format.** `lib/notes.ts` gets `waiting` and `next` in `NoteMeta` and one pure parser, `readShape(text)`, that returns the first paragraph, steps, story and the text left over. The page and the check both use it, so they cannot disagree.

**Check.** `checkNote(file, text)` returns a list of `{ line, problem, fix }`. It reports only what makes a note wrong:
- no frontmatter, a value outside the list, or an unknown field (`wating:`)
- `waiting` without a name or a real date
- `## Steps` with no box, or a `## Story` line with no date
- a note or attachment named in the text that does not exist
- `status: done` with a step still open: tick it, cut it, or reopen the note

It runs in three places:
- `write_note` refuses a bad note before writing it.
- A `PostToolUse` hook, `bun twin.ts note-check`, on Edit, Write and Bash calls that name `notes/`. It reads only notes changed by that call and hands the problems back. The guard hook, the same kind of process, takes about 50 ms.
- The brief, as today, for what slips past: a write from another tool or another agent's harness.

**Page.** The waiting line, the next button, Steps, Story, and "Read the whole note" for the rest. The next button uses the existing "Open in Claude" link, so the page still sends nothing by itself. In the list on the left, a note that waits says who for.

**Instructions.** `CLAUDE.md`, `docs/owner-files.md`, the templates in `idea`, `meeting` and `improve`, the `write_note` description, and the owner's own `invoice` skill, whose payment note is the clearest case of waiting. When a job closes, the agent that closes it adds one Story line to the note its brief names.

**The notes already there.** The 28 open todos, ideas and meetings get the parts they need, by hand from what each says, with the text kept. Closed notes, facts, decisions and feedback stay as they are.

**Files.** `lib/notes.ts`, `twin.ts` (`note-check`), `.claude/settings.json`, `lib/web/{notes,types}.ts`, `web/notes/`, the instructions above, `profile/lib/mcp.ts` (the owner's own, not in this repo).

Done when:
- All 198 notes read the same as before the change: the same title, status and text on the page.
- The check reports nothing on them except the two done notes that still hold open boxes, and each problem above has a test that fails without its rule.
- A note written wrong on purpose, once by Write, once by a shell append and once by `write_note`, is caught each time in a real session.
- The payment, the clip series and the feature note look like their stills (`kind-money.png`, `kind-series.png`, `note.png` without its release stages) at 375, 768 and 1440, and a note with a 200-character `waiting` name, 70 steps or an empty Story does not break.
- `bunx tsc --noEmit -p .` and `bun test` pass.

Size: ใหญ่. A new contract that every owner's notes follow. One run, one reviewer.

## Phase 2: press through, open, tick, and see the release stage

Built 24 Dec. What differs from the text below:
- A replaced note says so in a field, `replaced: <file>.md`. A sentence in Story cannot be read by the page in every language.
- A check is written as `checked <stage>` on a Story line, and `on <stage>` says the code is there when no branch can tell, as when a server is updated by hand.
- There is no half-full dot. "Seen, but one case is missing" cannot be read from a branch or a build, so it stays in words in the note.
- The build counts only when it ran on the latest code of the branch.

- **Links.** `notes/<file>.md` in the text becomes a link with the title of the note, a preview on hover and focus, and "Notes that mention this" at the end. A note whose Story says it is replaced says so in the preview.
- **Files.** CSV opens as a table, the first 200 rows. HTML and PDF are cards that open in a new tab. HTML keeps the locked headers attachments have today, so a file that needs scripts shows its text without them. The first page of a PDF is drawn where the OS can make one, and is a name and a size elsewhere.
- **Pictures in the text.** `![caption](file)` shows where it is written, for files in the note's own folder only.
- **Ticking.** A step can be ticked on the page. This changes a rule in `docs/design.md`, "the page never edits a note": the page may flip one box, on a line that still says what the page saw, with Undo, the way it changes `status:` today.
- **Release stage.** For a note whose Story holds a commit: the dots of that project's own route, with the furthest one in the list on the left. `lib/landing.ts` already answers which branch holds a commit.
  - The route is data per project in `profile/`, not a constant. In one real project the order is develop, uat, sit-2, then a branch per release; `sit` has been idle since March and `main` since 2024, so the built-in order would say "never released" forever.
  - Three facts are kept apart: the code is in, the pipeline passed, someone checked it. A dot is full only with all three. The check is a Story line, never a guess.
  - What cannot be read is left out, and the page says when the branches were last fetched.

Done when each part works on a real note, a commit known to be in uat and not in production reads that way, a file outside the note's folder is refused, and two pages ticking the same box end in one state with a message.

Size: ใหญ่. Links and files in one run, ticking and stages in a second.

## Phase 3: diagrams and options

Options were built 24 Dec, as `- [ ] name · what it gives and costs · picture.png`, with `[x]` on the pick.

The diagram spike was drawn the same day: three real flows, one straight, one with branches, one that loops back, from the same text both ways. Drawn by the page they are 13 to 40% shorter (607 against 1,004 px for the one with branches) and use the page's own type. In Mermaid's picture the page's fonts cannot load, and Thai tone marks touch the line above in a box of two lines. Our reader and the layout library come to 66 KB in the page. What is lost is every kind of diagram that is not a flowchart, which would stay as text. The owner picked "วาดเอง" and it was built the same day. A diagram above the first heading shows at the top of the note; one further down stays in the text.

- **Options.** `## Options` with one picture and one line each. Before a pick each has a button that opens Claude with the choice; the agent writes the pick into Story and the page marks it.
- **Diagrams.** Written as a `mermaid` block, the form agents already write. What draws it is decided by a still first, since the obvious answer costs a lot:
  - The Mermaid library works, but adds 105 packages and about 123 MB to an install that is 48 MB today, for a block no note has yet. Put straight into the page it draws black boxes, because the page's rules block styles inside the drawing. Shown as an image it draws correctly, Thai included, in under 60 ms, and needs `blob:` allowed for images.
  - Recommended: read the flowchart part of the syntax ourselves, use a layout library, and draw with the page's own type and colours, as in `kind-flow.png`. Anything it cannot read stays as text.
  - The spike: three real flows, one of them with branches, drawn both ways side by side. The owner picks.

Done when the three flows read well at 375 and 1440, a broken block shows its text and does not take the note down, and a note with no diagram loads none of the code.

Size: กลาง, after the pick.

## Not in

- An editor on the page, a whiteboard, or a graph of all notes. The owner writes by talking to the agent, and a graph is pretty and answers nothing.
- Formulas, footnotes and folding blocks: no note needs them.
- Rewriting closed notes.
- A database. The files stay the only copy.

## Decided here, say so if not

1. Ticking on the page may change a note (Phase 2). Everything else still goes through a chat.
2. Each phase stops for the owner before the next one starts.
