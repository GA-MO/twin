# Plan: twin's web app

`bun twin.ts web` opens a local page with five parts: Live, Projects, Notes, Growth, Profile. The owner approved a picture of each on 2026-12-22. The chat stays in Claude. The page is for seeing everything at once and for answering a job that waits.

## Why this shape

A page needs fresh data every couple of seconds. Two ways to get it:

| | Page asks the CLI | Page is served by the engine (chosen) |
|---|---|---|
| How | spawn `bun twin.ts … --json` per page, per poll | one process that calls `lib/` directly |
| Cost | about 0.5 s of CPU per poll, since `runs` parses every closed run | one read of the open runs, cached by file time |
| Actions | one spawn per click | `followup()` in process |
| Risk | none new | a listening port, so requests need checking |

The engine had "no daemon". The web is still not one: the owner starts it, it writes nothing on its own, and it ends with the terminal that started it.

## Modules

| File | Owns |
|---|---|
| `lib/web/types.ts` | what each page receives and may send (the contract, shared with the client) |
| `lib/web/guard.ts` | which requests are allowed, a pure function |
| `lib/web/serve.ts` | port, routes, bundle, start and stop |
| `lib/web/feed.ts` | one source per page: poll while someone watches, push when it changed |
| `lib/web/live.ts` `projects.ts` `notes.ts` `profile.ts` | pure: engine data in, page data out |
| `lib/web/read.ts` `lib/web/pulse.ts` `lib/web/usage.ts` | file reads: runs, transcript activity, skill and connection use |
| `lib/web/act.ts` | the actions, each through an engine function |
| `web/` | the React client, plain CSS with tokens, bundled by Bun at start |
| `web/live/` | the board: pure layout, light timing and camera, one imperative loop that paints |

## Rules the code keeps

- **Only this machine, only this page.** It listens on 127.0.0.1. A request must name that host (DNS rebinding), and must not come from another site (`Sec-Fetch-Site`, `Origin`). A change is a POST with JSON and the page's own header.
- **The page answers as the owner.** An answer goes through `followup()` with no session id, so the job stays with the chat that sent it and nothing needs `--take`. The page names the turn it is answering; when the job moved on, the answer is refused, never sent to the wrong question.
- **Undo before sending.** A click waits five seconds before it reaches the worker, since a sent turn cannot be taken back.
- **Buttons come from data, not from prose.** The report gets `answers`, short replies the worker offers. Approval gates and lock options already are data. Text is never parsed into buttons, since "A" in a question may be a second question and not a choice. A free answer box is always there.
- **No source, no number.** What cannot be read is left out of the page.
- **Reading only while watched.** No page open means no polling.
- **`TWIN_READ_ROOT`** shows another twin's data read-only, for development in a worktree. Every action and every other command refuses.

## Phases, one commit or more each

1. Server, guard, feed, `answers` in the report.
2. Live: phone still, board, sheet for one job, fixture run from start to finish without a reload.
3. Projects.
4. Notes.
5. Profile.
6. README, design.md, CHANGELOG, independent review.

## Done when

- One command starts it and prints the address. Ctrl+C leaves nothing running.
- All pages at 375, 768, 1280 and 1440, with loading, empty, error, long text and many jobs.
- Live's slowest frame on hover, drag, zoom and open stays near the prototype's 17.7 ms.
- `bunx tsc --noEmit -p .` and `bun test` pass.
