# Mods for twin web: an owner's own pages, characters, events, buttons and colours

สร้างครบทั้งแผนแล้วบน branch `claude/web-mods-266e0a` · ค้าง: เจ้าของลองใช้ ผ่านด่านใน `release-0.9.0.md` แล้วสั่งออกรุ่น

Owner, 24 Dec: "คนทำ mods ก็จะไปสั่ง twin ของตัวเองทำอยู่ดีแค่ต้องประมาณว่า update แล้ว mods ที่ทำไว้ต้องไม่พัง" → "แบบนี้ก็ไม่อิสระสิในการสร้าง card" → "แบบนี้ทุกอย่างใน engine ก็ส่งออกไปได้จะได้ custom ได้เยอะ" → "ทำทั้งทีเอาเต็มระบบไม่ต้องแยกรุ่น" → "สร้าง page custom เองยังได้เลย engine ควรมี event ให้ด้วยเพื่อตอบโต้กับ mods หรือ trigger บางอย่างจาก custom page/widget ได้เลย" → "ถ้าทำ page ได้แบบนี้ไม่ต้องมี widget เลยดีกว่าไหม" → "แก้ plan ตัด widget ออก แล้วเพิ่ม sources เลย" → "ถ้าผมอยากให้ agent หาข่าวที่ไม่มี web ให้ไปค้นตายตัวได้ไหมมีแค่สิ่งที่อยากได้" → "เพิ่มเลย" → "เพิ่มทั้ง 3 ข้อเข้า plan เลย" (memory, point to edit, going back).

An owner asks their own twin for a mod in chat. The twin writes files under `profile/`, and the page shows them. The engine is changed once, here; after that no mod touches engine code. An update must not break a mod.

## Decided

| Question | Answer | Who |
|---|---|---|
| Who makes a mod | the owner's own twin, on request | owner |
| What they make | whole pages, each with its own tab | owner |
| How free is a page | any HTML, CSS and JavaScript, inside its own frame | owner |
| Where a page's data comes from | engine data, code that fetches it, or Claude looking for it from a wish in words | owner |
| A page remembers, can be changed by pointing at it, and can be taken back to an earlier day | yes, all three | owner |
| Widgets | out: a page does all of it, and several things to watch are one page with several sources. They can be added later without breaking a page | owner |
| A mod that fails after an update | the update stays, only that mod pauses, with a Fix button | owner |
| How much engine data | everything the page can show, except the list under "Never" | owner |
| Mods hear the engine, and set things off in it | yes, both ways | owner |
| What needs a yes | an action that cannot be undone shows the engine's own window first; the mod only asks | gamo, open to a no |
| Releases | one, with all of it | owner |
| Colours and the owner's own buttons | in, since the owner asked for the full system | gamo, open to a no |
| Sharing mods between owners | out: a twin makes its own | owner |

## What is true today

- Characters are a closed list (`LOOKS` in `lib/looks.ts`), read by the profile schema, the page and the CLI. Pictures are served only from `web/live/faces`. Six of the seventeen paired characters also need their own eye travel in `web/live/face.css`, so a picture and eye positions alone are not enough.
- `scripts/faces/render.ts` writes into the engine. An owner's twin that used it would leave changed engine files, and `update` refuses to run then.
- An owner's collector shows on the page as a name and a status on Profile. Nothing it found is shown.
- The rule "import only `lib/command.ts` and `lib/collector.ts`" is prose. This owner's own files break it in six places, because there was no allowed way to read engine data.
- `update` never tries the owner's files on the new code.
- A page in the frame has no `localStorage`: the same wall that keeps it from the engine's page takes its memory away.
- The backup keeps `profile/` every hour and can save here on demand with a reason (`withSave` in `lib/backup.ts`); `lib/versions.ts` lists, compares and restores, for the identity files only.
- `lib/web/types.ts`, the shapes the page uses, changed in 12 commits between 0.5.0 and 0.8.1. Those shapes cannot be the promise.
- 221 colours are written outside `web/tokens.css` (239 with the characters' own).

## Proved before writing this (24 Dec, headless Chrome, outside the repo)

| Question | Result |
|---|---|
| Can a mod's frame read the page, call push, read the API or reach the internet | No. With its network opened on purpose, the push request reached the server and `lib/web/guard.ts` refused it as another site |
| Does a frame stuck in an endless loop freeze the page | No, the page kept its timer |
| Can the page tell a real press inside a frame from a script | Yes, `navigator.userActivation.isActive` |
| Is an error inside a frame seen outside | Yes, with its message |
| Can a page of several files (module, style, font, pictures) load inside the frame | Yes, from an address with a random key made at each server start; a guessed key gets 404 |
| Can a press inside a custom page open the engine's own window, over the frame | Yes |
| Can Claude find news from a wish alone, with no site named, and return set fields | Yes, one try with `claude -p` on Sonnet and only WebSearch and WebFetch: 73 seconds, two items of at most five, each with a link and a date, and a note where a date could not be confirmed |

Only Chrome was tried. Safari and Firefox are checked in step 3.

## The shape of each mod

One folder per mod. Deleting the folder removes it.

### Characters: `profile/looks/<name>/`

- `look.json`: `name`, `helper`, `shine`, `skin` (fur, jelly, candy, blocks), and for `twin` and `worker`: `eyes` (dark, light, glow, big), `at`, `w`, `h`, `gaze`, and optional eye colours.
- `twin.webp`, `worker.webp`: 384 × 384, no eyes. An optional `agent.webp`; without it the engine's sprout for that skin is used.
- `bun twin.ts look draw <name>` draws the pictures with the engine's own renderer from `draw.json` and an optional `shape.glsl` in the same folder, and writes only there. Pictures made any other way work too: `look check <name>` shows where the eyes land.
- `gaze` replaces the per-character lines in `face.css`; the built-in characters move to the same fields, so there is one way and not two.
- They come first in Change character, under "Made for you by <name>". They work in every place a face is drawn, the logo included.

### Pages: `profile/pages/<name>/`

```ts
import { definePage } from "../../../lib/page.ts";

export default definePage({
  title: "Home",
  uses: ["todo", "jobs"],
  can: ["open", "note.step", "job.approve"],
  sources: {
    gold: { everyMinutes: 60, run: async ({ now, secret }) => ({ price: 71250, change: 350 }) },
    rain: { everyMinutes: 30, run: async () => ({ temperature: 27, hours: [82, 94, 56] }) },
  },
});
```

- `index.html` draws it, in plain JavaScript, web components or a bundled framework. It fills the window under the bar and scrolls by itself.
- `uses` names engine data, `sources` fetches from outside. A page may have either, both or none. `can`, `on` and `actions` are described under Events and Actions.
- **Each source stands alone.** It has its own round, process, time limit and lock, through the machinery collectors have. When one fails, the page gets its last good value with `failed: { why, since }`, and the others go on. A source that never worked gives `value: null`.
- `sync` runs every 10 minutes, so while the page is open the server runs sources that are due sooner, down to one minute.
- Inside the frame:

  | Name | What it does |
  |---|---|
  | `twin.on(fn)` | calls `fn` with the data now and each time it changes: `{ todo, jobs, sources: { gold: { value, at, failed }, … } }` |
  | `twin.when(event, fn)` | calls `fn` when something happens, see Events |
  | `twin.do(action, input)` | asks the engine to do something, see Actions; answers `done`, `declined` or `failed` with why |
  | `twin.send(name, data)` | sends `my:<name>` to the owner's other pages |
  | `twin.store` | what the page remembers: `get(key)`, `set(key, value)`, `remove(key)`, `on(fn)`, see Memory |
  | `twin.path` | the place inside the page, kept in the address (`/my/<name>/…`), so Back and a reload work |
  | `var(--twin-…)` | the engine's colours and fonts, for a page that wants to match |

- A page that is not on screen is not loaded. Leaving it takes its frame away, so only `on` and `sources` go on.
- Files beside `index.html` are served to the frame only, under `/mod/<key>/<name>/`. The key is random and new at each server start, because the frame has no origin of its own and those files must be readable without one; without the key any website could read them. `page.ts` is never served.
- Tabs: the five of the engine, then the owner's pages in the order of `profile/pages/order.json`, which the twin changes on request. What does not fit goes under More, on a phone from the fifth on.
- Asking for one more thing to watch ("add the gold price to Home") changes a page that is there. The skill looks for a page that fits before it makes a new one, so tabs do not pile up.

#### A source that looks for it: `ask`

```ts
sources: {
  cafes: {
    everyMinutes: 1440,
    ask: "New cafés in Bangkok worth a visit, at most five",
    shape: z.object({ items: z.array(z.object({ title: z.string(), why: z.string(), url: z.url(), date: z.iso.date() })) }),
  },
}
```

A source has either `run` or `ask`. `ask` is what the owner wants, in their words, with no site named. `shape` is what the page draws. Everything else about a source holds here too: its own round, last good value, failing alone.

- **It only searches and reads.** `claude -p` gets WebSearch and WebFetch and no other tool, no MCP server, no project, no settings and none of the owner's identity, in an empty folder. The request holds the wish, today's date, the rules below and what was shown before; never engine data. A site that hides an order in its text has nothing to take and nothing to act with.
- **No source, no item.** `shape` must have a list of items with `url` and `date`; a page that would drop them is refused when it is checked. The rules in the request: open the page before naming it, say when something could not be confirmed, return an empty list before guessing. The answer is parsed with `shape`, and links that are not `http` or `https` are dropped.
- **New things only.** The links and titles shown in the last 30 days go with the request and are taken out of the answer. An empty round keeps the last items on the page, with their age, and says when it last looked.
- **Once a day unless told otherwise**, at most once an hour, one search at a time, three minutes each. `twin.do("source.refresh", { source })` looks again now, after a real press, and is refused while one is running.
- Without `claude` on the computer the source is off and says how to turn it on, like a collector that needs it.
- Two rounds of the same wish differ, and it can miss something real. When there is a site the owner trusts, `run` is faster and complete; the skill says so and may use both on one page.

#### Memory

`twin.store.set("water", 5)` is there after a reload, on another day and on the owner's other computers.

- One JSON file per key, `profile/pages/<name>/store/<key>.json`, so two computers that changed different keys merge without a conflict. It is backed up like the rest of `profile/`.
- `get` answers with the saved value or `undefined`. `on` hears a change made in another tab or by the page's own `on` handlers and actions, which read and write the same store.
- A page reaches only its own store. Another page hears about it through `twin.send`.
- No press is needed, because it changes nothing but the page. Writes are gathered for half a second, and one page holds up to 1 MB and 200 keys, 32 KB each; past that `set` fails and says so, and nothing is cut.
- `set` answers once the file is written, never before, so a page can show that something was not saved.

#### Changing a page by pointing at it

Every page of the owner's has a small Edit button in the bar, drawn by the engine.

- Pressing it lets the owner point: what is under the pointer gets an outline, a press picks it, Esc or Edit again ends it, and "The whole page" is always there. On a phone, a tap outlines and a second tap picks. While pointing, the page's own buttons do nothing.
- Claude then opens with the message filled in: the page, what was picked (its words, its place in the page) and an empty line for the owner to write on, such as "too big". Nothing is sent by itself.
- What was picked comes from inside the frame, where a news title may hold anything. It is cut to 200 characters, put in quotes, and named in the message as text from the page and not as a request.
- The page reloads when its files change, and keeps its memory and its `twin.path`.

#### Going back

- Before a twin changes a page or a character it saves a version with the reason ("Home: bigger gold price"), through the save the identity versions use. The hourly backup catches what was changed any other way.
- `bun twin.ts mod log <name>` lists the versions by date and reason, and `mod restore <name> <version>` puts the files back, saving the present ones first, so going back can itself be undone. The owner says it in words: "เอาหน้า Home เมื่อวานกลับมา".
- What the page remembers is not taken back unless the owner asks for it: a page from yesterday keeps today's ticks. A restore names this in one line.
- A page that was deleted comes back the same way.
- The restored page is tried on the code of today before it is shown. One that no longer works says so, with Fix.
- `lib/versions.ts` learns to keep more than the four identity files; there is no second store.

### Buttons: `profile/buttons.json`

`[{ "on": "project" | "note" | "job", "label": "Check the release", "say": "Is {project} ready to release?" }]`. The button opens Claude with the text filled in. It never runs anything itself. `on` may be limited to named projects or note kinds.

### Colours: `profile/theme.json`

Names from `web/tokens.css` with a new value each. Before that is possible, the 221 colours become tokens with no visible change. A theme whose text cannot be read on its background (WCAG AA) is refused with the pair that fails. The page stays dark or light by the theme's own `ink` and `fore`.

This is the largest part and the least asked for. It is last, and the rest does not depend on it.

## Events

A page hears them in two places: `twin.when` inside the frame while it is open, for a sound, a hop or a new drawing, and `on` in `page.ts`, which runs with the page closed too.

```ts
on: { "job.done": async ({ job }, { twin }) => { … } }
```

| Event | When |
|---|---|
| `job.started`, `job.asks`, `job.stuck`, `job.done`, `job.closed` | a job changes state |
| `note.added`, `note.changed`, `note.due` | a note is written, moves on, or reaches its day |
| `todo.added`, `todo.cleared` | something starts or stops needing the owner |
| `meeting.soon` | 10 to 20 minutes before, so that a closed page is told in time too |
| `project.pushed`, `project.idle` | commits reach the remote, or work sits uncommitted |
| `lesson.again`, `lesson.held` | a mistake is made again, or stays away 14 days |
| `collector.ok`, `collector.failed` | a round ends, a page's own source included |
| `update.ready`, `mod.paused`, `look.changed`, `day.started` | as named |
| `my:<name>` | sent by one of the owner's pages with `twin.send`, heard by the others |

- An event is the difference between two readings of `lib/open/`, worked out in one place, so an event can never say something the data does not. The last reading is in `state/open/`.
- With the page open they arrive in the time of the data they come from, 2 to 15 seconds. With it closed, at the next `sync`, up to 10 minutes.
- Each has an id and reaches a handler once, after a restart too. A handler that fails is tried again on the next round, three times, then the mod pauses.
- A mod does not hear what it did itself, and one that acts more than 30 times in an hour pauses. Two mods that set each other off stop there.

## Actions

A mod lists what it may do in `can`, as it lists data in `uses`. Profile shows every mod with both lists.

| Level | Actions | What happens |
|---|---|---|
| Free | `open` (a page, job, note or project), `toast`, `refresh`, `look.set`, `send`, and the page's own `store` | at once |
| Undo | `note.add`, `note.status`, `note.step`, `collector.run`, `source.refresh` | after a real press, with Undo where the page has it today |
| Ask | `job.answer`, `job.approve`, `job.pick`, `code.push`, `update`, `chat.open` | the engine's own window says what will happen, in the engine's words, and the owner presses there |
| Own | whatever is under `actions` in the mod's file | after a real press, in its own process; `confirm: true` puts it under Ask |

- The engine's window is drawn by the page, outside every frame, and its text comes from the job or the repository, not from the mod. A page that calls a push "Serve it" still shows "Push Checkout total?" with the branch and the commits.
- Actions go through the functions the page's own buttons use (`lib/web/act.ts`), with the same refusals when a job has moved on and the same five seconds to take it back.
- `chat.open` fills in a message in Claude and never sends it. Starting a new job goes this way, because a job needs a brief.
- From `on`, where nobody is pressing: Free, Undo and Own run; Ask does not run, it puts a line in what needs the owner, and the press there opens the same window.
- Production has no action. It is ordered in a chat, as now.
- What a mod did is written down with its name, so Growth does not count it as decided by the twin or typed by the owner.

## The data a mod may use

`lib/open/` holds one file per name: a zod schema, and one function that turns the engine's own data into it. The page's internal shapes are never sent.

| Name | What it holds | Fresh while open |
|---|---|---|
| `todo` | everything pending, ranked as in the brief | 5 s |
| `jobs` | open jobs: project, title, state, what it does now, steps, what it needs | 2 s |
| `projects` | branch, changed files, last commit, next step, 30 days of work | 5 s |
| `notes` | title, kind, status, project, due, waiting, next, steps | 5 s |
| `meetings` | the next 7 days | 10 min |
| `growth` | weeks, share left alone, lessons by title and date | 15 s |
| `decisions` | what the twin decided and when, by kind and project | 15 s |
| `days` | per day and project: messages and commits, counts only | 30 min |
| `news` | radar items: title, summary, group, link | daily |
| `packages` | advisories and major versions behind, per project | daily |
| `disk` | free, used, largest folders, in bytes | hourly |
| `repeats` | work ordered again and again | weekly |
| `inbox` | ideas from the phone | 10 min |
| `about` | the twin's name, character, skills, connections, what it may do, how well it knows each subject | 10 s |
| `update` | version now, version next | daily |
| `collector:<name>` | any collector, the owner's own included: title, status, time, text, items, and `data` when it returns some | its own round |

Disk, news, packages, meetings and repeats are only text on disk today. Their collectors start returning the numbers beside the text, in one optional `data` field that an owner's collector may use too.

## Never

- A mod changes no engine file and puts nothing on the page outside its frame.
- A mod never approves, pushes or answers by itself. It asks, and the owner presses in the engine's window. It cannot call the API.
- An action that is not in `can` is refused, and the refusal is said where the mod's errors are.
- What a frame shows has no network. What it needs from outside comes through `sources`.
- Not in the data, under any name: secrets, the owner's past messages to Claude, interview answers, the text of the identity.

`page.ts` is code on the owner's computer with the owner's rights, as commands and collectors already are. The frame protects the engine from what a page shows, such as a news title with a script in it. It does not make a stranger's `page.ts` safe to run, which is one more reason sharing is out.

## Why an update does not break a mod

1. **The surface is small and named.** `look.json`, `definePage`, the `twin` names, the files in `store/`, the names and fields of events and actions, `--twin-…`, `lib/open/`, `buttons.json`, the token names, `lib/command.ts`, `lib/collector.ts`. Fields may be added. None is removed, renamed or given another meaning.
2. **A release proves it.** `test/mods/<version>/` keeps one of each mod as written for that version, and nobody edits them later. `bun test` loads and draws all of them, and `bun run release` runs that test and stops when one fails.
3. **A wrong import is said at once.** Loading a mod, a command or a collector lists imports from outside the surface, and the brief names file and line. It warns and does not block, since six such imports work today. Those that only want engine data move to `lib/open/` in this work.
4. **`update` tries every mod on the new code** and says which paused and why. An error while drawing pauses the page too, with the message from inside. A failing source does not: it is marked in the data.
5. **A paused mod loses nothing.** A paused page keeps its tab, with what is wrong and since when in place of the page. A character falls back to Glass while `twin.json` keeps the owner's choice; today's schema replaces an unknown name, so that has to change. Fix opens Claude with the file, the error and both versions filled in.

## What changed while building, and why

| The plan said | It is | Why |
|---|---|---|
| The 221 colours outside `web/tokens.css` become tokens first | They stay where they are. `lib/theme.ts` maps every colour in the built CSS when there is a `theme.json` | 115 different values would have needed names. With no theme the CSS is served byte for byte as built, which is a stronger promise than pictures that match, and a colour written later is themed too |
| `theme.json` takes names from `tokens.css` | eleven of them, one new (`wait`, the glow round a job that waits), and `rain` as a list | the rest follows from these |
| More than 30 actions an hour pauses a mod | the 30 count what it does by itself. Presses are not counted; more than 10 in 5 seconds are refused | an owner who ticks 31 steps in an hour is not a loop |
| Two mods that set each other off stop at 30 | a chain of five events pauses both | with the page closed, one round is 10 minutes, so 30 would take hours |
| The page is imported to read what it declares | a child process reads it, kept in `state/open/pages.json` until a file or the version changes | a page that hangs while loading would stop the web page |
| | `link.open` is one more action, under Ask | a frame has no pop-ups, so a news page could not open an article |
| | `twin.path` also arrives in the data of `twin.on` | Back has to redraw the page |
| `job.done` when a job is done | also when it finished and waits to be landed | a finished job whose chat is closed shows as asking, so the event would never have come |
| Frames inside a page | are removed, and WebRTC with them | the policy that blocks the network does not cover WebRTC, and a frame inside the frame gave a page a fresh copy of it |
| The names are written in `docs/owner-files.md` | in `.claude/skills/mod/reference.md`, which it points to | every session that writes a note would have read them |
| `claude -p` for `ask` gets "no settings and none of the owner's identity" | `--safe-mode` and `--setting-sources ""` together, with a system prompt of its own | checked against a recorded request: the first alone sent the paths in the owner's permission rules, the second alone the memory folder's path and rules |
| `ask` every 24 hours | the same, and one that failed tries again after an hour | a day without news for one lost connection is too long |
| `refresh` runs the page's sources | those with `run`; one that asks Claude takes `source.refresh` | `refresh` needs no press, and a search is minutes of Claude's time |
| A source is `{ value, at, failed }` | plus `looked` | a round that found nothing has to say when it looked |
| Store keys | lower case only | macOS and Windows keep `A.json` and `a.json` in one file |
| A version is saved before a change, "with the reason" | the reason reads `before "bigger gold price"` | the version holds the page as it was before that change |
| | a page's memory is not saved while `page look` and `page try` open it | taking a picture must not count as a visit |
| A failed handler is tried on the next round | after a minute, then after five more | an open page looks every 2 seconds, so three tries were over in 5 |
| Going back writes the files of a version | only after every live file has been found in the version just saved; a page with a symlink or its own `.git` is refused | git keeps a link and not what it points to, so saving looked fine and the work was gone |
| `sync` runs what is due, then events, then the backup | the searches of `ask` come last | three searches are nine minutes, and the backup would wait for them |
| Try every mod on the new code | `bun twin.ts page try`, run by `update` after setup in the new code | the old code cannot say what the new one does |

Known limits:

- Claude Code puts the e-mail of the signed-in account in every request, `ask` included, and has no switch for it. The page a search reads could ask for it; in a test page that did, Claude refused and said so in its answer.
- A press counts for five seconds, as the browser counts it. A page that is pressed for one thing can use that press for another of its Undo or Own actions. It cannot press in the engine's window.
- A `preconnect` link written in the page's HTML is taken out, but one a script makes still opens a connection, and the host name in it can carry a few words out. No policy in the browser covers it.
- Removing WebRTC is done by a script inside the frame and is best effort. `page.ts` is the owner's own code either way.
- A twin on another computer that still runs an older engine does not know an owner's character and shows its first one there; its schema then drops the choice when it writes the profile.

## Order of work, one release

1. **Surface.** `architect` first: `lib/open/`, `lib/page.ts`, `lib/mods.ts` (find, check, pause), events and actions as types, the `data` field on collectors. Characters open up in `lib/looks.ts` and the profile.
2. **Characters**, with the drawing command.
3. **Pages**: serving the frame and its files, engine data, sources of both kinds, the tabs and their order, `twin.path`, `twin.store`. Then Safari and Firefox.
4. **Events**, open and closed.
5. **Actions** and the engine's window, then the buttons, which are `chat.open` without a frame.
6. **Update check, pause and Fix**, the kept mods, the import warning, the release gate. **Edit** by pointing and **going back** come here, because both lean on Fix and on the check.
7. **How a twin learns it**: `docs/owner-files.md`, a `mod` skill that makes a page or a character, looks at it at 375, 768 and 1280 with real and with empty data and fixes it before showing it, `docs/design.md`, the site in both languages.
8. **Colours.**

Tabs have to fit a phone: `.nav` has five columns today. The still of More comes first, with the longest label.

## Done when

- From an empty `profile/`, a twin asked in chat makes a character, a page with two sources and engine data that reacts to a finished job and asks to push it, and a button, and `git status` shows no engine file changed.
- The attack page from 24 Dec is a test: page, push, API, internet, moving the page and storage are all refused, in Chrome, Safari and Firefox.
- A job that finishes reaches a page's `twin.when` within 5 seconds, and with the page closed its `on` at the next `sync`, once each, also when the server or the computer restarts in between.
- A script that calls `twin.do` with no press gets nothing past Free. `job.approve` changes nothing until the press in the engine's window, and a job that moved on meanwhile is refused.
- Two mods that set each other off pause, and the brief says which.
- Every name in the data table returns real data on this computer, and valid empty data on a fresh install with no collector on.
- No secret, past message, interview answer or identity text is in any of it, tested with marked text planted in each.
- A mod broken on purpose pauses alone, the others keep drawing, and Fix opens Claude with the error. The character comes back by itself once repaired.
- An `ask` source with no site named returns real items whose links open, twice on two rounds with nothing repeated. A wish nobody can meet returns an empty list. A test page that orders Claude to read a file or call the API gets nothing, and marked text planted in the identity and in `profile/` never appears in the request.
- A tick made on a page is there after a reload, after a server restart and on a second computer after both sync. Two computers that changed different keys lose nothing. A full store refuses and says so.
- Another page's store, and a key such as `../x`, are refused.
- Edit on a real page: point, pick, and Claude opens with the page, the words picked and a place to write, at 375 and 1280. Picked text that reads like an order arrives in quotes.
- A page changed three times goes back to the first version and forward again, byte for byte, and keeps its memory both times. A deleted page comes back.
- One source broken on purpose: the page shows its last value and since when, and the other source goes on by its own round.
- A renamed field in `lib/open/` makes `bun run release` stop.
- An open page that does nothing costs close to no CPU, and ten pages in the tabs cost the same as one. Both measured, with the numbers in the report.
- Skeleton, empty, failed, paused and very long titles are drawn, in Thai and English, at 375, 768 and 1280.
- With no theme, every page looks the same as before the colours moved, compared picture by picture.
- `bunx tsc --noEmit -p .` and `bun test` pass.

Size: ใหญ่. `architect` before step 1, `blast-radius` on the profile schema and on the colours, one reviewer on the final diff.
