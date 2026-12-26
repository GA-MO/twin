# Files the owner and the agent write

Read this before writing a note with more than the usual fields, adding something to `profile/`, or answering what is backed up. `CLAUDE.md` holds the short version every session loads.

## Notes format

One file per note, `notes/<YYYY-MM-DD>-<slug>.md`, written by you directly:

```
---
kind: idea | todo | decision | fact | meeting | seed | feedback
status: open | thinking | started | done | dropped
project: <optional, a name from state/projects/index.md>
due: <optional, YYYY-MM-DD>
source: <optional, url or notes-inbox:<id>>
waiting: <optional, who it waits for>, <YYYY-MM-DD since when>
next: <optional, the next thing to do, in English, up to 60 characters>
replaced: <optional, the file name of the note that took its place>
---
# <title>

<one short sentence: where it stands>

## Options
- [ ] <name> · <what it gives and costs> · <picture or video in the note's folder>
- [x] <the one that was picked>

## Steps
- [x] <done> · <when, or a detail>
- [ ] <not done yet>
- [ ] ~~<no longer needed>~~ · <why>

## Story
- <YYYY-MM-DD> <what happened> · <who decided or how> · <commit>
```

Everything after the title is optional, and a note with none of it is shown as plain text. The parts serve two readers: the owner sees them on the Notes page without reading the note, and the next agent carries on from them without reading what came before.

| Work | Uses |
|---|---|
| a payment, an email, a client's answer | `waiting`, `next`, two or three steps |
| a series, a list of projects or fixes | Steps, one line each; six or more, long ones, or a cut one show as a bar with a count |
| a choice between designs | Options, `waiting: owner` until one is picked, the pick in Story |
| a rule, a decision, a fact | the text alone |

- `waiting: owner` means the owner has to do something. Take the line out when it stops being true.
- `next` is a button on the page. It opens Claude with this note and those words, so write what a press should do: "Draft a reminder", not "Reminder".
- The first paragraph shows beside `waiting` when it is up to 240 characters.
- `## Options`, `## Steps` and `## Story` keep these English names; the lines under them are in the owner's language. Story is newest first, so a new line goes on top. Each option, step and Story line stays on one line of the file.
- `replaced` is for a decision or a plan that no longer holds. The page says so on top and wherever the note is linked, so nobody works from the old one.
- Name another note as `notes/<file>.md`: the page shows its title and a preview, and lists on that note who mentions it.
- `![caption](file.png)` shows a picture from the note's own folder where it is written. HTML and PDF files in the folder open in a new tab, an HTML file without its scripts, and a CSV shows as a table of up to 200 rows.
- A commit at the end of a Story line, seven characters or more, shows how far the work has gone: the page looks for it in the branches of the note's project. When the first seven are all digits, write more of it, since a plain number is read as an amount. `· checked UAT` before the commit, or on a line above it, says somebody saw it work on that stage, and `· on UAT` says it is there when no branch can tell.
- The stages of a project come from its branches: develop, the test branches, then main. When its real route is another one, write it in `profile/stages.json`: `{ "<project>": [{ "name": "UAT", "branch": "uat" }, { "name": "Production", "branch": "release-*" }] }`, in order. A stage with no `branch` is reached by Story lines alone.
- `## Options` shows the choices side by side. Until one has `[x]`, each has a button that opens Claude with the pick. The agent then ticks it, writes it in Story and corrects `waiting`. A mix of two is an option of its own; `- [ ] ~~name~~` is one that was ruled out.
- A `mermaid` block that is a `flowchart` is drawn on the page, in the page's own type, and anything else in one stays as text. Write boxes `a[name<br/>detail]`, questions `b{ask}`, links `a -->|words| b` or `a -.-> b`, and `:::key` after the one box to notice. Colours are left out. `subgraph`, a link from a box to itself, `x` and `o` ends and more than 60 boxes are not read, and the block then stays as text. Above the first heading it shows at the top of the note, below one it stays where it is written. Keep it to what fits on a phone: about eight boxes, two or three side by side.
- Keep a part only when it says something. An idea nobody started has no steps.

A hook (`bun twin.ts note-check`) reads each note after it is written and hands back what is wrong: an unknown field, `waiting` with no real date, Options or Steps with no box, two picks, a picture that is not in the folder while the choice is open, a Story line with no date, an item that runs over two lines, a flowchart that cannot be read, a link to a note that is not there, or `status: done` with a step still open. A note written some other way is checked by the brief while it is open.

Attachments (screenshots, recordings, exports) go in `notes/<YYYY-MM-DD>-<slug>/`, the folder named after the note that uses them; a folder with no note of that name shows in the brief, and closing a run that named it writes that note (kind fact, status done, the runs and notes that use it). "remember that…" (`จำไว้ว่า…`) → `kind: fact`; "we decided…" (`ตัดสินใจแล้วว่า…`) → `kind: decision`; "remind me / I have to…" (`เตือน/ต้องทำ…`) → `kind: todo`.

## The owner's own additions

When the owner asks for a command, a data source, a skill or a standing instruction of their own ("add my own command X", "เพิ่มคำสั่ง X ของผมเอง"), write it under `profile/`, never in the engine: `profile/` is theirs and gitignored, so `git pull` of a new engine never touches it, and backup keeps it.

- A command is `profile/commands/<name>.ts` exporting `defineCommand({ usage?, help, run(args, { profile, secret }) })` from `../../lib/command.ts`. `bun twin.ts <name>` runs it at once and `bun twin.ts` lists it.
- A collector is `profile/collectors/<name>.ts` exporting `defineCollector(...)` from `../../lib/collector.ts`, the same shape as `collectors/`. Its files go to `state/<name>/` and its brief section shows next sync: `bun twin.ts sync <name>`.
- A skill is `profile/skills/<name>/SKILL.md`; run `bun twin.ts setup` so Claude Code sees it.
- A page of their own in the web page, with its own tab, is `profile/pages/<name>/` (`page.ts`, with widgets or an `index.html` of its own). A character is `profile/looks/<name>/`. Buttons on projects, notes and jobs are `profile/buttons.json`, and the colours of the web page `profile/theme.json`. `bun twin.ts mod log <name>` lists earlier versions of a page or character and `mod restore` brings one back. Use the `mod` skill for all of them: its `reference.md` holds every name they may use.
- Standing instructions for this repo go in `profile/CLAUDE.md`, which `CLAUDE.md` imports.

Names are a-z 0-9 -; a file starting with `_` is a helper, not a command. A name the engine already uses is the engine's, and the brief says so. A broken file breaks only itself: run it once and fix what its error names. Import only from `lib/command.ts`, `lib/collector.ts`, `lib/page.ts` and `lib/open/index.ts` (`readOpen("todo")` reads engine data); the rest of the engine may change on any pull, and the brief names each import from it. A collector that also returns `data` gives its numbers to the owner's pages.

## Backup

`notes/`, `journal/` and `profile/` are gitignored. Every hour `sync` snapshots them into the private ref `refs/twin/backup` (never a branch) and pushes it only to a remote named `backup`, as branch `twin-backup` (`git remote add backup <private repo>`), never to `origin`. Images and video under `notes/` stay out of the snapshot, since git keeps every version forever, and go to releases of the same repo instead (`twin-files-<YYYY-MM>`), listed in the branch `twin-files`. This needs a private GitHub repo and `gh` signed in; `bun twin.ts machines` says when they are only on this computer. Links, names that start with a dot, `node_modules` and files over 1.9 GB are left out. A picture deleted here is deleted on the other computers; its content stays in the release. When many go at once, twin asks first: `machines --deleted` if it was meant, `machines --restore` to bring them back. Images in `profile/` (a signature, eval cases) are in the snapshot.
