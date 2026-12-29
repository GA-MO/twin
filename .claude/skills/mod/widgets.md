# Widgets

A page of widgets holds only what is the owner's. The grid, the turning, the forms, moving widgets and the look come from twin itself (`_twin/`), so an update makes every page better at once. `bun twin.ts page draft <page>` starts one.

| File | Holds |
|---|---|
| `layout.js` | `layout`, the names in order, and `options`, the ones to choose from in a draft |
| `widgets/<name>.js` and `widgets/<name>.css` | one widget; both files must be there |
| `page.ts` | the sources, `uses` and `can` |
| `page.css` | the background of the page, on `html` or `body`, and `.tw-name{color:…}` for the names under the widgets (`font-size` there makes them larger, 12px without it). Without the colour, or with one that cannot be read there, twin picks white or dark by the background. For a font of their own, put the file in the page's folder and name it with `@font-face`; it needs Thai letters when the page has Thai. Chrome does not know `ui-rounded` |

There is no `index.html`: with a `layout.js`, twin makes it. A page that has an `index.html` of its own is drawn by that file alone. It can still use `_twin/kit.js`, or show the grid somewhere in it with `<main id="grid"></main>`, `<footer id="foot"></footer>`, `_twin/base.css` and `<script type="module" src="_twin/shell.js"></script>`. To read what the kit does, open `web/widgets/kit.js`. Never copy those files into a page.

The grid fills itself from the list: 6 columns on a wide screen, 4 on a tablet, 2 on a phone. `s` is 178 × 178, `m` 378 × 178 and `l` 378 × 392. A few widgets grow to fill the window. Many keep these sizes and the page scrolls, so draw for these sizes and put what matters first in the list. A medium one reads best for most wishes; large is for the one thing they open the page for, and nothing is taller than large: when they ask for more, offer smaller rows, a list that scrolls (say how many there are, or let the last row show half, so they see there is more), or two widgets, and show it before it goes in.

A long page can have groups. A line that starts with `# ` in `layout` is a heading, and what follows belongs to it:

```js
export const layout = ["jobs", "# Work", "work", "push", "log", "# Money", "gold"];
```

Each group has a grid of its own under its heading. Widgets before the first heading stand on top without one. A heading is one or two words, up to 40 characters, and no two are the same. Groups earn their place from about ten widgets, and one that fills whole rows (6 columns: `s` takes 1, `m` and `l` take 2, `l` is two rows high) looks best.

## One widget

```js
import { fill, from, html, keep, press } from "../_twin/kit.js";

export const title = "Coffee";
export const size = "s";
export const keeps = ["cups"];

export const draw = (w, { sources: { beans }, kept }) => from(w, beans, [kept.cups], (now) => {
  fill(w.front, html`<div class="in col"><h3>${now.name}</h3><button class="num big mt">${kept.cups ?? 0}</button></div>`);
  press(w, ".big", () => keep("cups", (kept.cups ?? 0) + 1));
});
```

```css
.w-coffee{
.front:not(.sorry){background:#3b2418;color:#fff}
.big{font-size:52px}
}
```

- `draw(w, data)` runs at each change and every 30 seconds, so a countdown stays right by itself. `data` is what `twin.on` gives (the names in `uses`, `sources`) and `kept`, the values of the keys named in `keeps`. It only draws: what it writes or asks for goes in `start` or behind a press, because a widget that is off the page is drawn too, small, while the owner arranges.
- `from(w, source, inputs, draw)` waits for a source, says why when it has never worked, and draws again only when its value or `inputs` changed. Without a source it is `part(w, inputs, draw)`: put in `inputs` everything the drawing shows.
- `html` escapes every value. `fill(w.front, …)` puts it in. `press(w, ".name", act)` listens. A field keeps its caret, and a list that scrolls keeps its place, when it has a `data-key`.
- A list longer than its widget shows the nearest or the latest first and keeps it in sight. What is above and what is below are both counted ("4 more above"), and a press moves by less than what is in view, so that nothing is jumped over. A row that lost its month or year on the way is read wrong.
- What a press takes away (a date struck out, a bill deleted) comes back with one press: show what went and **Undo** in the same place, only for as long as the thing is as that press left it (the other computer may have changed it since).
- A field of your own where the owner types a date does what `form` does, says the day it understood in words before it saves, and asks when it can be read two ways (02/03). Every field of a form is in sight at every size, or the form says that there is more below.
- A field for a number has `inputmode="decimal"` (or `numeric`; with `type="number"` a part of it cannot be marked): each press then marks the number until something is typed, so 3 typed on 2.4 is 3 and not 2.43. In `form` a field without a `type` is one.
- `run(w, action, input)` does an action, gives its outcome or `null` when it was not done, and keeps why it failed in `w.trouble`; `whyIn(w)` shows it. `ask(w, words)` opens Claude with the words.
- `keep(key, value)` draws at once and saves, and puts the old value back when it could not; `null` removes. Names that start with `twin.` are twin's own. While twin is out of reach (it restarts, or was stopped) the value stays on the page and is saved when twin is back, and twin's own line says so; it is lost only when the page is closed before that, or when the same key was changed somewhere else meanwhile. `page.kept` holds the values as they are now, for a press that comes after the drawing, and `page.redraw()` draws again. It answers why when it could not.
- `form(w, { title, fields, note, save })` turns the widget over for one to two fields, three on an `l`: `{ name, label, hint, value, type, min, max }`. Without `type` it takes a number above 0, or from `min` when 0 is a real answer (stock), up to `max`; with `"text"` or `"date"` it takes that, up to 200 characters, and under a date it says the day in words. To take a thing out, put a button of your own on the widget rather than an empty field. For a field of your own: an answer of more than a few words is a `textarea`, and a press that is not taken says so, such as a fourth digit on a pad that stops at three. What is in a field is selected when it opens, and the name under the widget says ✓ when it is saved. Give `max` a sensible limit: 24 for 2.4 is an easy slip. `save(values)` answers why it could not, or nothing: that is also the place to refuse 3.5 bags, in the owner's language.
- `${character("look", { who, size })}` inside `html` draws the character the owner chose, with its eyes and how it moves, so never draw one from `about.look`. The moods are `look`, `work`, `ask`, `stuck`, `listen`, `quiet` and `done` (asleep); `who` is `twin` or `worker`. It moves by itself: `ask` and `stuck` hop every two seconds, `work` hops all the time, and the others only breathe. The twin's own characters also turn a little; one the owner made does not, and needs nothing for it. Several of them side by side go in step, unless each has its own `--at` (`.b .tw-face{--at:-1.3s}`). Tilt or mirror `.tw-face`, never what is inside it, which moves. It changes when they choose another, so do not write its name on the page.
- The character is on the page only while something calls it, so seeing it means something needs the owner. `come(w)` calls it to this widget with a "!", `come(w, "look")` only to look, `come(w, "glad")` for a short hop when something went well, and `come(w, null)` lets it go. Give each widget that has a limit or a state the owner must act on one line in `draw`, `come(w, isDue ? "ask" : null)` (`dev` `checks`), and tell the owner when it will come. Never call it to decorate. It comes up from behind the widget with one hop, and goes on hopping under its "!" until it is let go. For an owner who finds that too much (customers waiting, a small screen, "not so bouncy"), use `come(w, isDue ? "look" : null)`: it comes the same way, then stays, breathes and blinks, without a "!", so let the widget itself say what is due. It leaves with one hop. Tell the owner what makes it go, and when that takes days (an order on its way) offer a button that lets it go before. When two call, it goes to the one that called last. To the widget that reads `jobs` it goes by itself when a job needs them.
- An owner who does not want the character on a page: `.companion{display:none}` in its `page.css`.
- `export const isNest = true` makes the widget a place where the character stays when nothing calls it, for an owner who wants it on the page all the time; leave room for it and place it with `>.companion{…}` in the CSS (`home` `twin`).
- `start(w)`, when there is one, runs once, when the widget is first on the page, for `twin.when`.
- Name each source a widget shows in its own `.js`, not only in a helper file: the owner can take a widget off the page, and a source that no widget on the page names is not looked up, unless the page has `on` handlers.
- For words and numbers: `count`, `short`, `signed`, `some`, `list`, `clock`, `hourText`, `dayOf`, `dayText`, `daysUntil`, `daysSince`, `ago`.
- The kit's own words ("Done", "3 min", "Could not look") are English for everyone, like the rest of twin's web page.
- `about: { says, reads, looks, hears, keeps, does }`, when there is one, is on the back of the widget: `says` is a sentence in the owner's language and the others are lists of names, `{ says: "…", looks: ["run sales"], keeps: ["beans"] }`.
- The CSS sits inside `.w-<name>{ }`, with `@keyframes` outside it. No selector in it reaches the name under the widget, the button that takes it off or the character, not even a bare `p`, `i`, `span` or `button`; only a rule that names `.companion` does, to place the character. What `.w-<name>` itself gets still counts for all of it, the name too: its size, `padding`, `opacity`, `visibility`, `filter`, `transform`, `overflow`. A bare `p` or `button` does change the back of the widget and twin's form: give yours a class, or write `.front p`. Ready classes: `in` (the padding, and what `position:absolute` inside it counts from), `bg` (fills the widget), `col`, `split`, `end`, `mt` (pushed down), `right`, `grow` (may get narrower than its words; it does not fill what is left), `num` (large digits, set close, so not for "4 of 5"), `sub`, `strong`, `mid`, `white`, `clip1`, `clip2` and `clip3` (cut after that many lines), `pill`, `round`. Classes that start with `tw-` are twin's, and so are `w`, `front`, `sorry` and `companion`; any other name is yours. Leave the `position` of `.front` as it is. Words in a button of your own start at the left: give it `text-align:center` or a grid.
- A widget that throws says so in its own place and the others go on. `page look` and `page try` name it.

## A drawing

What the owner picks from. The same two files, with the values typed in and nothing behind them:

```js
import { fill, html } from "../_twin/kit.js";

export const title = "US dollar";
export const size = "s";
export const isDrawing = true;

export const draw = (w) => fill(w.front, html`<div class="in col"><h3>US dollar</h3><p class="num big mt">33.91</p><p class="sub">Thu 24 Dec</p></div>`);
```

Nothing in it can be pressed, `page look` takes only the wide picture, and `page keep` refuses it until the line `isDrawing` is out. Building it means putting `from(w, …)` around the same markup.

## Finished ones to start from

Two pages in `examples/`: `home` (a morning in one look) and `dev` (a day of coding). `bun twin.ts page draft <name> home` starts a whole page from one. To lift a single widget, copy its two files into the draft's `widgets/` and its source from the example's `page.ts`; `security` and `release` also need `match.js`.

They hold the settings of somebody else until you change them:

- `home`: in `page.ts` `PLACE` (name, latitude, longitude, timezone), `PACKAGE` and the wish in `gigs`; in `widgets/trip.js` `HOME`. `gold` is the Thai price in baht: outside Thailand, put in something the owner does watch.
- `dev`: in `page.ts` `CODE`, which is `devRoot` in `bun twin.ts profile`, and `STACK`, the packages the owner's projects use. `checks` sees public GitHub repos only. `servers` needs `lsof`, so not on Windows.

Take out each widget that shows the owner nothing of theirs: its name in `layout.js`, its two files and its source. A page of five that matter is better than nine.

| Widget | What it shows | Reads | Does |
|---|---|---|---|
| `home` `jobs` | the job nearest to done as a rocket, launched by a press | `jobs` | `job.approve`, `open` |
| `home` `gold` | a price, its last four weeks and what the owner's own is worth | two `run` sources, memory | |
| `home` `air` | the air now and the best hour to run | a `run` source | |
| `home` `today` | the date and the next two meetings | `meetings` | |
| `home` `water` | glasses drunk today, as a level | memory | |
| `home` `twin` | where the owner's character rests, and how much waits for them | `about`, `jobs` | `open` |
| `home` `gigs` | something Claude looks for once a day, as a poster | an `ask` source | `link.open` |
| `home` `npm` | a number for each of 30 days | a `run` source | |
| `home` `trip` | days left until a day the owner typed | memory | |
| `dev` `work` | the job that waits, answered in place | `jobs` | `job.answer`, `job.approve`, `job.pick`, `open` |
| `dev` `security` | what Claude found, compared with what is on this computer | an `ask` and a `run` source, memory | `source.refresh`, `note.add`, `chat.open`, `link.open` |
| `dev` `log` | what happened, also while the page was closed | nine events, memory | `open` |
| `dev` `checks` | many small states as one ring | a `run` source | `chat.open`, `link.open` |
| `dev` `push` | one total and the shares of it | `projects` | `chat.open` |
| `dev` `servers` | what runs on this computer, stopped by a press | a `run` source | its own action, `refresh` |
| `dev` `standup` | three lines made from three kinds of data | `days`, `jobs`, `notes` | `chat.open` |
| `dev` `step` | the next step of a note, ticked in place | `notes` | `note.step` |
| `dev` `release` | the one new version that matters | an `ask` and a `run` source, memory | `chat.open` |
