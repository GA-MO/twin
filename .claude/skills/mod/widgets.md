# Widgets

A page of widgets is one shell and one file for each widget, so a new one never touches the others. `bun twin.ts page draft <page>` gives the shell; do not write another.

| File | Holds |
|---|---|
| `layout.js` | `layout`, the names in order, and `options`, the ones to choose from in a draft |
| `widgets/<name>.js` and `widgets/<name>.css` | one widget; both files must be there |
| `page.ts` | the sources, `uses` and `can` |
| `page.css` | the background of the page and the colour of the names |
| `shell.js`, `kit.js`, `base.css` | the grid, the turning, the forms, the look. Leave them as they are |

The grid fills itself from the list: 6 columns on a wide screen, 4 on a tablet, 2 on a phone. `s` is 178 × 178, `m` 378 × 178 and `l` 378 × 392. The shell makes them larger or smaller to fit the window, so draw for these sizes. A medium one reads best for most wishes; large is for the one thing they open the page for.

## One widget

```js
import { fill, from, html, keep, press } from "../kit.js";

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

- `draw(w, data)` runs at each change. `data` is what `twin.on` gives (the names in `uses`, `sources`) and `kept`, the values of the keys named in `keeps`.
- `from(w, source, inputs, draw)` waits for a source, says why when it has never worked, and draws again only when its value or `inputs` changed. Without a source it is `part(w, inputs, draw)`: put in `inputs` everything the drawing shows.
- `html` escapes every value. `fill(w.front, …)` puts it in. `press(w, ".name", act)` listens. A field keeps its caret when it has a `data-key`.
- `run(w, action, input)` does an action and keeps why it failed in `w.trouble`; `whyIn(w)` shows it. `ask(w, words)` opens Claude with the words.
- `keep(key, value)` saves and draws again; `null` removes. It answers why when it could not.
- `form(w, { title, fields, note, save })` turns the widget over for one to two fields.
- `start(w)`, when there is one, runs once, for `twin.when`.
- `about: { says, reads, looks, hears, keeps, does }`, when there is one, is on the back of the widget.
- The CSS sits inside `.w-<name>{ }`, with `@keyframes` outside it. Ready classes: `in` (the padding), `col`, `split`, `mt` (pushed down), `num`, `sub`, `strong`, `mid`, `white`, `clip1` to `clip3`, `pill`, `round`.
- A widget that throws says so in its own place and the others go on. `page look` and `page try` name it.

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
| `home` `twin` | the owner's character and how much waits for them | `about`, `jobs` | `open` |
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
