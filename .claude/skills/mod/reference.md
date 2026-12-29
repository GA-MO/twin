# What a mod may use

Everything here keeps its name and meaning across updates. Anything else in the engine may change, and the brief names each file of the engine that a mod imports from outside the list here. A later version may add a field, and a value to `state`, `kind`, `status` or `how`: draw something for one you do not know.

## A page

`profile/pages/<name>/page.ts`:

```ts
import { definePage } from "../../../lib/page.ts";

export default definePage({
  title: "Café",
  uses: ["jobs", "about"],
  can: ["open", "toast", "job.approve"],
  sources: {
    beans: {
      everyMinutes: 60,
      run: async ({ now, secret }) => {
        const res = await fetch("https://example.com/beans.json", { signal: AbortSignal.timeout(10_000) });
        if (!res.ok) throw new Error(`the shop answered ${res.status}`);
        return await res.json();
      },
    },
  },
  on: { "job.done": async ({ job }, { twin }) => { await twin.do("toast", { text: `${job.title} is done` }); } },
  actions: { water: { label: "Water the plants", confirm: true, run: async (input, { now }) => "watered" } },
});
```

Only `title` is required, up to 60 characters.

| Field | Holds |
|---|---|
| `uses` | names under Data |
| `can` | names under Actions; anything else is refused |
| `sources` | what it fetches: `everyMinutes`, optional `timeoutSeconds` (60), `run`; or a wish that Claude looks for, see Sources that look. Each one runs and fails alone. `run` has no browser and none of the owner's logins: for a site behind a login, ask for a file they can save from it, or a key. While the page is open they run on time, down to one minute; closed, with `sync` every 10 minutes. With `everySeconds` (1 to 59) in place of `everyMinutes` it is live, see Live sources |
| `on` | handlers for Events, run with the page closed too |
| `actions` | its own actions, run after a press; `confirm: true` asks first |

`page.ts` runs in short processes of its own, so nothing in memory stays between runs, live sources apart. It is never sent to the browser.

## Inside the page

`index.html` and any files beside it (scripts, styles, pictures, fonts, sound) are served to the page. A page with a `layout.js` and no `index.html` is made of widgets, and twin draws it (`widgets.md`). Use relative addresses and `<script type="module">` for more than a few lines. The page fills the window under the top bar and scrolls by itself. It has no network, no `localStorage` (use `twin.store`), no pop-ups and no frames inside it: data comes through `twin`. A `<form>` is never submitted, not even to its own `submit` handler: listen to the button's `click` and to Enter in the field.

```js
const stop = twin.on(({ jobs, about, sources, path }) => draw(jobs, sources.beans));
twin.when("job.done", (event) => hop(event.job));
const answer = await twin.do("job.approve", { job: job.id });
twin.send("table.ready", { table: 4 });
twin.path = "table/4";
```

- `twin.on(fn)` calls `fn` as soon as there is data and each time something changes. A source is `{ value, at, looked, failed }`: `value` is the last good one or `null`, `at` its time in ms, `looked` when it last worked (later than `at` when it found nothing new), `failed` is `null` or `{ why, since }`.
- `twin.when(event, fn)` hears an event while the page is open.
- `twin.do(action, input)` answers `{ state: "done", value? }`, `{ state: "declined" }` or `{ state: "failed", why }`. Show `why`. In `page.ts`, an action that needs the owner answers `{ state: "asked" }`: nothing has happened yet.
- Words from anywhere else (a title, a search result, a note) go in with `textContent`, or through `html` of `_twin/kit.js`, never with `innerHTML`: they can hold a script. There is no `document.write`.
- `twin.send(name, data)` reaches the owner's other pages as `my:<name>`.
- `twin.store` is what the page remembers, see Memory.
- `twin.path` is the place inside the page. Setting it changes the address, so Back and a reload work; the new value also arrives in `twin.on`.
- Colours: `--twin-ink` (the background), `--twin-panel`, `--twin-raised`, `--twin-selected`, `--twin-fore`, `--twin-body`, `--twin-mut`, `--twin-live`, `--twin-late`, `--twin-wait`, `--twin-asleep`, `--twin-rain`, `--twin-line`, `--twin-fill`, `--twin-fill-hover`, `--twin-font` (Latin and Thai). The page starts dark in that font; its own CSS wins over every default.
- The owner's character: `character(mood)` from `_twin/kit.js` draws it whole (`widgets.md`); a page with an `index.html` of its own also links `_twin/face.css`. To draw it yourself, `about.look.twin.picture` goes straight into `<img src>`. It has no eyes: draw them at `at` (two points), `w` wide and `h` high, on a square of 64 × 64.
- An error while the page loads or inside a `twin.on` or `twin.when` function pauses the page. An error after a press shows a line above it.

`profile/pages/tabs.json`, `{ "order": ["home", "dev"] }`, holds the order of the tabs. Pages it does not name come after, in alphabetical order. A page name may not start with `draft-`.

### Live sources

`everySeconds: 2` is for what moves while the owner looks at it: the processor, the network, a file that is being written. It runs only while the page is on the screen. When they go to another tab, cover the window or close it, it stops, and nothing is written to the disk. All live sources of a page run in one process that stays while the page is looked at, so a `let` outside `run` holds the last reading, for a difference or a line of the last minute. `timeoutSeconds` is 10. It costs the computer something at each round: a reading takes well under the time between two, and starts no program it can do without.

How often, as a start:

| What | How often |
|---|---|
| processor, graphics, network | `everySeconds: 2` |
| memory, a build that runs | `everySeconds: 5` |
| disk, battery, a file of theirs, servers on this computer | `everyMinutes: 1` |
| prices, exchange rates | `everyMinutes: 1` to `15`, not oftener than the site changes them |
| weather, air | `everyMinutes: 30` to `60` |

What must be known with the page closed (an event, a warning) is not live: use `everyMinutes`. A widget may use both, a live number over a line of the day.

### Files on the computer

A source reads anything `run` can read. A file on the owner's computer:

```ts
import { readFileSync } from "node:fs";

const cells = (line: string) => [...`${line},`.matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map(([, cell = ""]) => cell.replace(/^"|"$/g, "").replaceAll('""', '"'));

sources: {
  sales: {
    everyMinutes: 1,
    run: async () => {
      const [head = [], ...rows] = readFileSync("/Users/nina/Documents/sales.csv", "utf8").trim().split(/\r?\n/).map(cells);
      const good = rows.flatMap((row) => {
        const [day, item = "", price = ""] = row, baht = Number(price.replaceAll(",", ""));
        return row.length === head.length && day && price.trim() && Number.isFinite(baht) ? [{ day, item, baht }] : [];
      });
      return { rows: good, left: rows.length - good.length };
    },
  },
}
```

- Ask the owner to drag the file into the chat: that gives its address. Do not search their computer for it, and do not ask them to move a file that something else writes.
- One bad row must not stop the rest. Look at each row or record alone, count the good ones, and say on the widget how many were left out and which. A row with more or fewer cells than the first line is a bad one too: 1,200 typed without quotes makes two cells, and counts as 1. Throw only when nothing can be read.
- When a site answers in pages, compare what you got with the total it names. "14 papers" out of the first 200 hits is not a count.
- `run` gets `now` and `secret`, not what the page remembers.
- When the newest try failed, the widget keeps the last good value and its name says since when and why, so throw an `Error` in words the owner understands ("line 110 has no amount"). Let every other error through as it is: twin has the words for no connection, an answer that is late or cannot be read, and a file that is missing. The cause is `why` in `state/brief/<page>.<source>.json`, so read it before you run the source again. A source with `everySeconds` writes that file only when you run `bun twin.ts sync <page>.<source>`.

## Sources that look

When the owner says what they want and names no site, a source holds the wish and Claude searches for it:

```ts
import { z } from "zod";

sources: {
  cafes: {
    ask: "New cafés in Bangkok worth a visit, at most five",
    shape: z.object({ items: z.array(z.object({ title: z.string(), why: z.string(), url: z.url(), date: z.iso.date() })) }),
  },
}
```

- `shape` must have `items`, each with a `url` and a `date`: show both, so the owner can open the page it came from. Write the wish in the owner's language, with how recent and how many.
- It looks once a day; `everyMinutes` changes that, 60 at the least. One search takes one to three minutes. `twin.do("source.refresh", { source: "cafes" })` looks now, after a press: show that it is looking.
- Run `bun twin.ts sync <page>.<source>` once before `page look`, which never searches, and again after you change the wish or the `shape`: a changed one starts over, with nothing counted as shown.
- `items` must be allowed to be empty: no `min` or `nonempty`.
- Only things not shown in the last 30 days come back. When a round finds nothing new, the last items stay with their `at`.
- It gets the wish, the date and what was shown before. It cannot see the owner's data, and it can only search and read public pages.
- Two rounds of one wish differ, and it can miss something. When there is a site the owner trusts, `run` is faster and complete. One page may use both.

## Memory

```js
const cups = (await twin.store.get("cups")) ?? 0;
const saved = await twin.store.set("cups", cups + 1);
if (saved.state === "failed") say(saved.why);
await twin.store.remove("cups");
twin.store.on(({ key, value }) => draw());
```

It is there after a reload, on another day and on the owner's other computers. `on` hears a change made in another tab or by `page.ts`, whose handlers and actions have the same `get`, `set` and `remove`. Keys are a-z 0-9 . _ - in lower case, up to 80. Values are text, finite numbers, true and false, null, lists and plain objects: up to 32 KB for a key, 200 keys and 1 MB for a page. `set` answers once the file is written, `store/<key>.json` in the page's folder. The page writes `{ "twin": 1, "at": <ms>, "value": …, "when": { … } }` in it (`when` is twin's own: the time each item and field last changed), and a file with the bare value is read too; another page's `run` can read it that way (`value` when there is one). To put a first value in yourself (the shifts they typed in the chat), write the bare value to that file on the draft: a key the page does not have yet comes along with `page keep`, so take out what you set while trying. A key it has keeps what the owner put in, and `page keep` names it: when they asked you to change that very thing ("one more wedding"), `mod save` the page, then change `value` in the file on the page itself, after the keep; an open page shows it by itself. No press and no entry in `can` is needed. Keys that start with `twin.` are twin's own. 

**A list the owner adds to** (bills, clients, dates) is one key that holds a list, and each item has an `id` that never changes. The widget names the key in `keeps`, so it is there at once after a reload, without a source that reads `store/`:

```js
import { dayOf, keep, page } from "../_twin/kit.js";

export const keeps = ["bills"];
const change = (id, part) => keep("bills", (page.kept.bills ?? []).map((b) => (b.id === id ? { ...b, ...part } : b)));
await keep("bills", [...(page.kept.bills ?? []), { id: crypto.randomUUID(), name, amount, paid: null }]);
await change(id, { paid: dayOf() });
await keep("bills", page.kept.bills.filter((b) => b.id !== id));

const isThere = (id) => page.kept.bills.some((b) => b.id === id);
form(w, { title: bill.name, fields, note: "", save: (_, changed) => (isThere(id) ? change(id, changed) : "This bill was deleted on your other computer.") });
```

A form can stand open while the other computer changes the same bill. So save only what changed since it opened (`changed` of `form`, or compare with what your own form started with), onto the item as it is now.

One key holds about 200 such items. Never drop old ones by yourself: say that it is nearly full and ask.

**Two computers** take in each other's changes about every hour, so the owner can change the same thing on both. Both changes are kept when they are in different keys, in different parts of a plain object, or in different items of a list whose items have an `id` (or are texts, each once): an amount corrected on one and a tick on the other both hold. Where both changed the same field of an item, or one took out what the other changed, the later change of that one thing wins, an Undo too. In a list of numbers or texts, and deeper than the fields of an item, the computer that wrote the key last wins. Work totals out while drawing and never keep one beside the things it adds up.

- Never count an `id` (1, 2, 3) and never use one again: two computers would give the same one to two things, and one of them is lost.
- What starts again each day carries its day, `{ day: dayOf(), cups: 3 }`, and is read as empty on another day (`home` `water`). The later day is then kept whole.
- When the place in a list counts (from and to, the days of a week), an object says it better: `{ from: "09:00", to: "17:00" }`, `{ mon: …, tue: … }`.

## Data

`bun twin.ts page data <name>` prints it as it is now. Times are in ms, days are `YYYY-MM-DD`.

| Name | Holds |
|---|---|
| `todo` | what is pending, ranked as in the brief |
| `jobs` | open jobs: project, title, `state` (working, asking, stuck, paused, ship, done), what it does now, steps, what it needs |
| `projects` | branch, changed files, commits not pushed, days since the last commit, next step |
| `notes` | title, kind, status, project, due, waiting, next, steps |
| `meetings` | the next 7 days |
| `growth` | weeks, and lessons with the days each came back |
| `decisions` | what the twin decided for the owner |
| `days` | messages and commits per day and project |
| `news`, `packages`, `disk`, `repeats`, `inbox` | news for the owner, package warnings, space in bytes, work ordered again and again, ideas from the phone. Empty, or `null` for `disk`, until that collector is on |
| `about` | the twin's name and character, skills, connections, what it may do, how well it knows each subject |
| `update` | the version now and the next one |
| `collector:<name>` | any collector, the owner's own included: status, text, items, and `data` when it returns some |

`page.ts` and the owner's commands and collectors read the same data with `readOpen("todo")` from `lib/open/index.ts`.

A job, field by field:

- `needs` says whether it waits for the owner, and is `null` when it does not. `needs.kind`: `question` (`questions`, and ready `answers`), `approve` (`gates`, such as `push`), `pick` (`picks`), `stuck`, and `land`: finished, and no open chat is putting its work in. Count "needs you" from `needs`, not from `state`.
- `state` `ship` is a job that is finished and whose work is not in the next branch yet; `done` is finished with nothing left. With `needs: null` both are only finished. Live says that nobody is stuck then, and Projects counts them among those that wait, until their work is in or their report is read. So a widget for "what needs me" shows finished jobs too, under words of their own ("Finished, to land", "Finished, read its report") with a button that opens the job, and its large number says what it counts.
- `steps.done` of `steps.of` are behind it, and `steps.title` is the one it is on, or `null` between two. Live counts that one: "4 of 5" when 3 are done and the fourth is under way.
- `startedAt` is the whole job's. How long it has waited counts from `finishedAt`. `activeAt` is its last sign of life, and `isQuiet` is true when a working job gave none for ten minutes: Live says "Quiet" then, so say it too, and do not work it out from `activeAt`. `now` is empty while it has said nothing yet.
- After the owner says yes to a push the job works again, and nothing says it is pushed until its next report. Write "working", never "pushed".
- Its branch, its target and its report are not here. Say so when they ask, and offer `open` with `{ job }`, which opens the job itself. Never read `runs/` or `state/` for more: an update can change what is in them.

`projects`: commits not pushed are those of the branch that is checked out. A branch that was never pushed counts as 0.

## Events

Each has `name`, `id`, `at` and the field in brackets.

`job.started` `job.asks` `job.stuck` `job.done` `job.closed` (`job`) · `note.added` `note.changed` `note.due` (`note`) · `todo.added` `todo.cleared` (`todo`) · `meeting.soon` (`meeting`, 10 to 20 minutes before) · `project.pushed` `project.idle` (`project`) · `lesson.again` `lesson.held` (`lesson`) · `collector.ok` `collector.failed` (`collector`) · `update.ready` (`version`) · `mod.paused` (`mod`) · `look.changed` (`look`) · `day.started` (`date`) · `my:<name>` (`from`, `data`)

An open page hears them within seconds, `on` in `page.ts` at the next `sync` when no page is open. Each reaches a handler once. A handler that throws is tried again after a minute and after five more, then the page pauses. A page does not hear what it did itself.

### A warning when a number crosses a line

"Tell me when gold passes 52,000" is a source, the owner's limit in the page's memory, and a handler that speaks once each time the line is crossed:

```ts
import { z } from "zod";
import { readOpen } from "../../../lib/open/index.ts";
import { definePage } from "../../../lib/page.ts";

const Gold = z.object({ price: z.number() });

export default definePage({
  title: "Home",
  can: ["toast"],
  sources: { gold: { everyMinutes: 10, run: async () => ({ price: 52_100 }) } },
  on: {
    "collector.ok": async ({ collector }, { twin }) => {
      if (collector.name !== "home.gold") return;
      const limit = z.number().safeParse(await twin.store.get("gold.limit")).data;
      const { price } = Gold.parse((await readOpen("collector:home.gold"))?.data);
      const isOver = limit !== undefined && price >= limit;
      if (isOver && (await twin.store.get("gold.told")) !== true) await twin.do("toast", { text: `Gold is ${price.toLocaleString("en")}, over your ${limit.toLocaleString("en")}` });
      await twin.store.set("gold.told", isOver);
    },
  },
});
```

- The widget sets the limit (`form` and `keep("gold.limit", …)`), shows it beside the number, and calls the character while the line is crossed (`come(w, isOver ? "ask" : null)`).
- It works with the page closed, and goes on when the owner takes the widget off the page. To stop it they remove the limit, so give the form a way to do that.
- A draft hears no events. After `page keep`, run `bun twin.ts sync` once, which only notes where things stand. Then set the limit on the other side of today's number, run `bun twin.ts sync <page>.<source>` and `bun twin.ts sync`, see the notification, and put the limit back.
- Tell the owner in plain words how fast it is: within about 10 minutes while the computer is on. Asleep or off, twin cannot look, and it warns after it wakes. When `schedule` is false in `bun twin.ts profile`, it looks only while the web page is open: say that too, and in the widget itself.
- A warning nobody sees is worse than none. Send one while the owner is there and ask whether it came up on their screen; when it did not, their computer is not letting it through (on a Mac: System Settings, Notifications, Script Editor). In the widget, say when it last looked and what it last warned about.

## Actions

| Action | Input | What happens |
|---|---|---|
| `open` | `{ page, path? }`, `{ job }`, `{ note }` or `{ project }` | goes there |
| `toast` | `{ text }` | a short message; from `on`, a notification |
| `refresh` | `{ source? }` | runs the page's own `run` sources now |
| `look.set` | `{ look }` | changes the character |
| `send` | `{ name, data }` | the same as `twin.send` |
| `note.add` | `{ title, kind?, project?, due?, text? }` | adds a note, with Undo |
| `note.status` | `{ file, status }` | with Undo |
| `note.step` | `{ file, index, line }` from the note's `steps` | ticks or unticks it, with Undo |
| `collector.run` | `{ name }` | runs a collector now |
| `source.refresh` | `{ source }` with a wish | looks again now, up to three minutes |
| `job.answer` | `{ job, text }` for a `question`, `pick`, `approve` or `stuck` | asks the owner first |
| `job.approve` | `{ job }` for an `approve` | asks the owner first. The window shows the job's own words, its commits and its branch, and says that a yes to a push lets it push to any branch until it reports back: promise no more than that on the widget |
| `job.pick` | `{ job, picks: { l1: "name" } }` from the job's `needs.picks` | asks the owner first |
| `code.push`, `update` | nothing | asks the owner first |
| `chat.open` | `{ text }` | asks first, then fills in a message in Claude |
| `link.open` | `{ url }` | asks first, then opens a new tab |

The first five run at once. The next five and the page's own actions need a real press inside the page. The rest open twin's own window over the page, in twin's words, and the owner presses there. From `on` nobody is pressing: those that ask are kept as a line for the owner until the job moves on, `source.refresh` and `open` are refused, and the others run. Text that looks like a password or a key is refused. A page that does more than 30 things an hour by itself pauses.

## Buttons

`profile/buttons.json`:

```json
[{ "on": "project", "label": "Check the release", "say": "Is {project} ready to release?", "only": ["shop"] }]
```

`label` is up to 40 characters. `only` is optional: project names, or kinds for a note.

| `on` | Words it fills in |
|---|---|
| `project` | `{project}` |
| `note` | `{note}` (the file) `{title}` `{project}` `{kind}` |
| `job` | `{job}` (the id) `{title}` `{project}` `{state}` |

## Colours

`profile/theme.json`, every name optional, each `#rrggbb`:

```json
{ "ink": "#f6f1e7", "fore": "#2a241c", "live": "#0b63b0", "late": "#9a4a00", "rain": ["#ff8fc7", "#ffc857", "#6ee7d8"] }
```

| Name | Where |
|---|---|
| `ink`, `panel`, `raised`, `selected` | the background, then each layer above it |
| `fore`, `body`, `mut` | headings, text, quiet text |
| `live`, `late`, `wait`, `asleep` | work and buttons, lateness and warnings, the glow round a job that waits for the owner, what is at rest |
| `rain` | 2 to 12 colours of the line round that job |

`ink` and `fore` have to be far apart, 6 to 1 or more. What is left out follows from the ones given, and so does every other shade on the page. A light `ink` with a dark `fore` makes a light page. A text or button colour you leave out is moved until it can be read. One you give has to reach 4.5 to 1, or the file is refused and `page try` names the pair.

## Characters

`profile/looks/<name>/` holds `look.json`, `twin.webp` and `worker.webp` (384 × 384, no eyes), and an optional `agent.webp`. `look draw` makes them from `draw.json`, `agent` only when it is in there:

```json
{
  "twin": { "layers": [{ "shape": 200, "material": "candy", "top": "#f5cc9e", "bottom": "#e09e66" }], "eyes": { "y": 0, "gap": 0.25, "z": 0.5 } },
  "worker": { "layers": [{ "shape": 31, "material": "candy", "top": "#7a4a3a", "bottom": "#3f221c" }], "eyes": { "y": -0.1, "gap": 0.25, "z": 0.55 } }
}
```

- Layers are painted in order, the last one in front. `material` is `candy` (glossy plastic), `jelly` (see-through), `fur` or `blocks`.
- Shapes 0 to 199 are the engine's: 31 is a ball a little wider than high, 81 a rounded square, 63 a flan. The list with the character each belongs to is `ENGINE_BODIES` in `scripts/faces/faces.html`, to read and not to change. 200 and up are yours, from `shape.glsl`.
- The drawing goes from -1 to 1 both ways, up is positive. `eyes`: `y` their height, `gap` how far each is from the middle, `z` how far forward the surface is there.

`shape.glsl` has these three functions. `S` is the shape number:

```glsl
float ownShape(vec2 p){ if(S==200)return rb(p,vec2(0,-.1),vec2(.4,.4),.2); return length(p)-.7; }
float ownPuff(vec2 p){ if(S==200)return sq(p,vec2(0,-.1),vec2(.62)); return dq(p,vec2(0),vec2(.72)); }
vec3 ownPaint(vec3 p,vec3 c){ return c; }
```

- `ownShape` is the outline: below zero inside. Helpers: `el(p,centre,radii)` an ellipse, `rb(p,centre,half,round)` a rounded box (`round` is added outside `half`), `cp(p,from,to,r0,r1)` a rod, `tz(p,bottom,top,halfHeight)` a cup around 0,0 (`bottom` and `top` are half its width there, plain numbers; for another place give it `p-vec2(x,y)`), `tri(p,r,round)`, `rot(p,angle)`, `sm(a,b,k)` joins two softly, `min` joins them hard.
- `ownPuff` is how thick it is at `p`: `dq` for a dome, `sq` for a squarer one, 0 for a thin even slab. Let it reach a little past the outline everywhere, or the edge comes out as a flat plate with a pillow on it.
- Every name you add yourself starts with `own` (`ownEar`): the engine has names of its own beside yours, and a later version may have more.
- `ownPaint` changes the colour at a point, for spots or stripes; `p.z > 0.` is the front.

`look.json`: `name`, `helper` (what a worker is called), `shine` (a colour), `skin` (`fur`, `jelly`, `candy` or `blocks`; it picks the helper's helper), and for `twin` and `worker`: `at`, `w`, `h` on a 64 × 64 square, `eyes` (`dark`, `light` on a dark body, `glow`, `big`), optional `colors` (`lit`, `halo`) and `gaze` (`x`, `y`, `dx`, `dy`, `lift`, in percent, for how far the eyes travel; keep it near 1 when the eyes sit inside glasses). `look draw` writes `at`, `w` and `h` again and keeps the rest.
