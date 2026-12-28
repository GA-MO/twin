# Moving characters: every character of twin turns, hops and squashes at 60 pictures a second

ขั้น 1 ถึง 4 สร้างแล้วบน branch `claude/moving-characters` ขั้น 5 รวม develop และรีวิวทั้ง branch แล้ว · รอ: 0.9.0 ออก · ลง develop ได้หลัง 0.9.0 ออกแล้วเท่านั้น

Owner, 28 Dec: "ผมอยากให้ทำกับตัวการ์ตูนเดิมไม่เพิ่มตัวใหม่" → "แบบ A แต่ภาพควรเป็นแนว 3d เหมือนเดิม" → "มันดูเป็นเจลลี่เยอะเกินไป" → "พอดีแล้ว" → "วางแผนทำทุกตัวเลย"

Today a character is one still picture with live eyes, so its body never turns. After this, all nineteen looks turn like a solid thing, hop and squash a little, in the web page. The motion is the one the owner approved in `notes/2026-12-28-twin-cat-character/soft-preview.html`. It is not designed again here.

## Decided

| Question | Answer | Who |
|---|---|---|
| Which characters | the ones twin has, all of them, no new one | owner |
| Hands and feet | none | owner |
| Look | the glossy 3D of today, no sticker border | owner |
| How soft | squash to 88%, stretch to 107%, back in shape at once, no wobble, no bending | owner |
| How smooth | 60 pictures a second | owner |
| Order | the owner's own set (Onigiri) first, all others only after they have used it on their page | gamo, open to a no |
| The owner's own pages, and characters an owner made | they hop and squash, they do not turn | gamo, open to a no |
| When | after 0.9.0, because its gates are closed and a new thing opens them again | gamo |

## Proved before writing this (28 Dec, outside the repo)

| Question | Result |
|---|---|
| Can every character turn | Yes. All 38 drawn ones and all 16 pictures of Glass and Candy were baked and looked at from the left, front and right (`every-character.png` in the note's folder) |
| Glass and Candy are not in `scripts/faces`. Can they still turn | Yes. Their drawing code was found in the chat of 22 Dec and baked again (`glass-candy-turn.ts.txt`). The dark glass jumped from grey to black at 4°, from one light in front of it. Without that light it stays even, a little darker than today |
| What is cut off | Of the 1,900 pictures of the 38 drawn ones, one: the goldfish touches the edge. Glass and Candy were only looked at |
| Do the eyes sit where they do today | Yes, within 0.1 of 64, except the three made of blocks, which are 2.4 to 3.6 off because their camera stands to the side |
| What it costs to run | Twelve small ones moving: 11.7% of one core, against 6.9% today, on a page with nothing else on it |
| How big the files are | 10.3 MB for all 54, about 8 MB at quality 80 with no difference seen at 200 px. Today 0.7 MB. The page loads only the set in use |
| Large sizes | At 200 px on a sharp screen a turning body is slightly softer than today's picture, most on fur |

Not known yet: the cost on the real Live page, a 120 Hz screen, Safari, and how it feels on Windows.

## How it is made

- **Browser**: the hop, the squash and the lean, as CSS animations of `translate`, `scale` and `rotate`. They run without JavaScript.
- **Sheet**: one WebP per body with 50 pictures, 49 for turning (24° each way, 1° apart) and one fallen, 228 px each.
- **Canvas**: draws one picture of the sheet and the live eyes over it, so blinking, moods and following the mouse stay. Under 76 px it draws 30 times a second, which brought the same bench from 19.3% to 11.7% of one core.
- **Still picture**: today's file stays. It shows until the sheet has come, when motion is turned off, when a character is off the screen, and where many looks show at once.

## Steps

### 1. The bake

`bun scripts/faces/turns.ts` bakes all 54, or only those named after it, into `web/live/turns/<body>.webp` and `lib/turns.ts`. `faces.html` got the turn and the light fixed to the body. The found code of Glass and Candy is `scripts/faces/first/`, a package of its own with three.js, because owners install the dev dependencies of the engine too: run `bun install` there once before baking those two. The still pictures are not touched.

The eyes are not baked. `lib/turns.ts` holds where they sit on each body, and `eyeMove` in `lib/turn.ts` works out how far a turn moves them from the place they have today, through the real camera, which mended the three made of blocks.

To mend on the way: the goldfish's fall, the eyes and camera of the three made of blocks, the colour of the dark glass, and a fall that reads as one for bodies that look the same lying down (gear, flower, star, circle).

Done when one command makes all 54 again, a test fails for a body that is cut off or has no eye positions, and the owner's note has a picture of each one turned both ways, fallen, and with eyes.

Sheets are committed once, at the end of this step, because each new bake adds about 8 MB to the repo for ever.

### 2. The page, with Onigiri only

`web/live/Face.tsx` and `FaceInside.tsx` draw a turning body where there is a sheet and today's picture where there is none. New files in `web/live/`: `motion.ts` (how far it is turned at a time, no DOM, unit tests), `turning.ts` (one clock for all, which skips what is off the screen), `drawing.ts` (the canvas) and `sheets.ts` (a sheet is loaded once and let go two seconds after its last face). `gaze.ts` also gives the turn to the body.

A sleeping or quiet character is greyed once in its picture, never with a CSS `filter`: on five small sleeping ones the filter alone took the real Live page from 3 to 9 points over today.

Every mood is drawn: `look`, `work`, `ask`, `stuck` and `done` as approved. `listen` is `look`, turned to the reader and leaning in. `quiet` only breathes. These two were not in the preview, so the owner sees them here first.

Done when the owner has used it on their own page for a day and says yes. Nothing of step 3 starts before that.

| Limit | Fails when |
|---|---|
| CPU, 12 small ones, the same bench | over 12.5% of one core |
| CPU, the real Live page with 12 working | more than 6 points over today, same day, three rounds |
| Longest gap between pictures at 60 Hz | over 34 ms |
| Memory of sheets | more than the bodies on screen, about 12 MB each |
| Motion turned off in the system | anything moves |

Measured on 28 Dec with Onigiri, headless Chrome at 2x, all processes, share of one core, middle of shuffled rounds:

| What | Today | Turning |
|---|---|---|
| Twelve small ones (5 rounds) | 4.9 | 10.0 |
| The real Live page with one job working (3 rounds) | 13.4 | 15.3 |
| Longest gap between pictures, 42 on the page | | 18.5 ms |

Every other set costs what Onigiri does. Side by side in three rounds, drawing only (page and GPU): Onigiri 9.9, Cat 10.0, Robot 10.2, Glass 10.2, Fluffy 9.9, today 5.1. On a busy Mac both Onigiri and Cat read 18. The other Chrome processes add 0.3 in most rounds and about 4 in some, today's characters included; why is not known.

The same bench read 17.6 when other work kept the Mac busy, and the approved example 17.8 beside it, so compare only within one run. The real Live page was not measured with 12 working: that many jobs were not there. Greyed sleeping ones, a sheet that is missing, a dimmed card and a switch of the system's motion setting were tried by hand.

If the large size on Profile looks soft next to today, only the twin's sheet is baked at 288 px, and the file and memory cost is told.

### 3. All the others

The seventeen pairs with their four helpers, then Glass and Candy with their colours for each state. The cat's big pupils, the glowing eyes of Robot and Kitty, and the narrow eyes of Retro keep their own kind. Profile, where all nineteen show at once, keeps still pictures and moves only the one under the mouse and the chosen one.

The kinds of eyes are drawn in `drawing.ts`: the cat's pupil moves inside its iris, a glowing eye keeps its halo, and a cross or a closed eye takes the colour the eye has today. A body turns when `lib/turns.ts` has it. In the picker a tile wakes after 120 ms under the mouse, so passing over it loads nothing. When the picture has to change, the old one stays until the new sheet is there, and a sheet that cannot be read gives today's still picture. Sleeping ones have the grey they have today.

The open picker with the mouse on a tile, nine faces moving, 28 Dec, three rounds each of page and GPU: 19.2 against 11.3 today, 8 points more while it is open. Drawing every size 30 times a second still leaves 6, and resting the ones behind the dialog saved nothing that could be measured, so neither is done.

Done when each look was seen in each mood in Chrome at 30, 46 and 200 px, the picker stays under the limits of step 2, and a change of look never shows an empty place.

### 4. Owners' pages and their own characters

They get the hop, the squash and the lean from `_twin/face.css` with the picture they have. No name, class or file of the 0.9.0 surface goes or changes. A 384 × 384 picture is still all an owner has to give.

The motion lives in `web/live/face.css` alone, for turning bodies and still pictures both; `turning.css` keeps what needs a sheet, and the two states only twin's own pages have: calm and pressed. A character an owner made also hops when it is pressed in twin's own pages. `stuck` hops like `ask`, as it did, because there is no fallen picture. The character that comes to a widget keeps its dive and its rise, within the same 88% and 107%.

Found on the way: in 0.9.0 `--at` had no value on an owner's page, so nothing there that used it moved, not even a blink. It has one now, so characters on pages that exist start to blink, look around and hop. The changelog has to say so.

What an owner wrote for 0.9.0 still counts: a mood that had no motion got it at no specificity, so any rule of theirs that stops it wins, except one inside `@layer`. A `scale`, `rotate` or `translate` of theirs on `.tw-bob` loses to the hop; on `.tw-face` it stays. `animation-composition: add` would mend that, and was turned down: Chrome then draws the motion without the GPU, 10.4% of one core for one character against 5.6% (three shuffled rounds, page and GPU).

Measured in Chrome and WebKit, the same in both: `ask` 88 to 107% and 19% up, `work` 91 to 105% and 14% up, `done` 94 to 95%.

The owner's Home with its one character: 11.3 against 5.6 before, when it did not move at all (four shuffled rounds, page and GPU, share of one core).

Done when `test/mods-kept.test.ts` passes with 0.9.0 untouched and `look check` shows the new motion.

### 5. Land

`docs/design.md` says why it is made this way, in place of "a body cannot turn". Whole test set on macOS, Windows and Ubuntu, one independent review, Safari by hand. Then develop, the owner's own twin for some days, and a release on the owner's word.

The review of the whole found that a body that stands still was gone after the graphics card started again, because its picture was never drawn a second time. It is now, as soon as the browser says so. A body also keeps its angle and its gaze when the mood changes, and is drawn 60 times a second on screens of 90, 100 and 165 Hz too.

Taken as it is: a card on Live zoomed in past its own size shows a slightly soft body on a sharp screen, and a window moved to a sharper screen keeps the old sharpness until the page is opened again.

## Not in this plan

- Fur that sways with a hop. It needs more pictures for every direction; how many was not measured.
- Turning for characters an owner made. `look draw` could bake a sheet later without changing `look.json`.
- Hands, feet, sounds, new characters.

## Turned down

| Way | Why not |
|---|---|
| Draw the 3D live on the page | about twice the CPU of a sheet in the first test (32.6% against 13.2% or less) |
| Put the hop in the sheet too | that was the 30 pictures a second version, and more pictures for each mood |
| Turn 2° at a time | half the size, but a step of about 3 px at 200 px |
| Leave Glass and Candy still | Glass is what every new owner sees first |
