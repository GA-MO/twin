# Pages to start from

Two finished pages in `examples/`: `home` (a morning in one look) and `dev` (a day of coding). Copy the whole page when the owner wants most of it, or lift one widget into theirs. Pictures to show the owner: `site/public/web/own-page.webp`, `site/public/web/own-page-dev.webp`, and `own-page-dev-behind.webp` beside them, where each widget names what it uses.

## To use one

1. Copy the folder to `profile/pages/<name>/`. Any name works.
2. Change the settings at the top of `page.ts`. They belong to somebody else until you do:
   - `home`: `PLACE` (name, latitude, longitude, timezone), `PACKAGE`, the wish in `gigs`. `gold` is the Thai price in baht: outside Thailand, put in something the owner does watch.
   - `dev`: `CODE` is `devRoot` in `bun twin.ts profile`, `STACK` the packages the owner's projects use. `checks` sees public GitHub repos only. `servers` needs `lsof`, so not on Windows.
3. Take out each widget that shows the owner nothing of theirs: its source, its function, its name in the list and its letter in the three `grid-template-areas`. A page of five that matter is better than nine.
4. `bun twin.ts sync <name>.<source>` for each source, then `page look`.

## The widgets

| Widget | What it shows | Reads | Does |
|---|---|---|---|
| `home` `jobs` | the job nearest to done as a rocket, launched by a press | `jobs` | `job.approve`, `open` |
| `home` `gold` | a price, its last four weeks and what the owner's own is worth | two `run` sources, memory | |
| `home` `air` | the air now and the best hour to run | a `run` source | |
| `home` `today` | the date and the next two meetings | `meetings` | |
| `home` `water` | glasses drunk today, as a level | memory | |
| `home` `twin` | the owner's character and how much waits for them | `about`, `jobs` | `open` |
| `home` `gigs` | something Claude looks for once a day, as a poster | an `ask` source | `link.open` |
| `home` `npm` | a number for each of 30 days | a `run` source | |
| `home` `trip` | days left until a day the owner typed | memory | |
| `dev` `worker` | the job that waits, answered in place | `jobs` | `job.answer`, `job.approve`, `job.pick`, `open` |
| `dev` `holes` | what Claude found, compared with what is on this computer | an `ask` and a `run` source, memory | `source.refresh`, `note.add`, `chat.open`, `link.open` |
| `dev` `log` | what happened, also while the page was closed | nine events, memory | `open` |
| `dev` `checks` | many small states as one ring | a `run` source | `chat.open`, `link.open` |
| `dev` `push` | one total and the shares of it | `projects` | `chat.open` |
| `dev` `servers` | what runs on this computer, stopped by a press | a `run` source | its own action, `refresh` |
| `dev` `standup` | three lines made from three kinds of data | `days`, `jobs`, `notes` | `chat.open` |
| `dev` `step` | the next step of a note, ticked in place | `notes` | `note.step` |
| `dev` `release` | the one new version that matters | an `ask` and a `run` source, memory | `chat.open` |

`kit.js` in each page has the shared part: `html` that escapes every value, `part` that draws a widget only when its own data changed and keeps the caret in a field, `from` for a source that has not come or has failed. `flip` in `home` turns a widget over for a small form; `turn` in `dev` turns it over to say how it works.
