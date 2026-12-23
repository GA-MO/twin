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
---
# <title>
```

Attachments (screenshots, recordings, exports) go in `notes/<YYYY-MM-DD>-<slug>/`, the folder named after the note that uses them; a folder with no note of that name shows in the brief, and closing a run that named it writes that note (kind fact, status done, the runs and notes that use it). A note with a bad frontmatter shows as ⚠ in the brief. `จำไว้ว่า…` → `kind: fact`; `ตัดสินใจแล้วว่า…` → `kind: decision`; `เตือน/ต้องทำ…` → `kind: todo`.

## The owner's own additions

When the owner asks for a command, a data source, a skill or a standing instruction of their own ("เพิ่มคำสั่ง X ของผมเอง"), write it under `profile/`, never in the engine: `profile/` is theirs and gitignored, so `git pull` of a new engine never touches it, and backup keeps it.

- A command is `profile/commands/<name>.ts` exporting `defineCommand({ usage?, help, run(args, { profile, secret }) })` from `../../lib/command.ts`. `bun twin.ts <name>` runs it at once and `bun twin.ts` lists it.
- A collector is `profile/collectors/<name>.ts` exporting `defineCollector(...)` from `../../lib/collector.ts`, the same shape as `collectors/`. Its files go to `state/<name>/` and its brief section shows next sync: `bun twin.ts sync <name>`.
- A skill is `profile/skills/<name>/SKILL.md`; run `bun twin.ts setup` so Claude Code sees it.
- Standing instructions for this repo go in `profile/CLAUDE.md`, which `CLAUDE.md` imports.

Names are a-z 0-9 -; a file starting with `_` is a helper, not a command. A name the engine already uses is the engine's, and the brief says so. A broken file breaks only itself: run it once and fix what its error names. Import only from `lib/command.ts` and `lib/collector.ts`; the rest of the engine may change on any pull.

## Backup

`notes/`, `journal/` and `profile/` are gitignored. Every hour `sync` snapshots them into the private ref `refs/twin/backup` (never a branch) and pushes it only to a remote named `backup`, as branch `twin-backup` (`git remote add backup <private repo>`), never to `origin`. Images and video under `notes/` stay out of the snapshot: git keeps every version forever, and the evidence they hold already lives on the card or MR. Images in `profile/` (a signature, eval cases) are kept.
