# Testing 0.9.0 before it goes out

เริ่มแล้ว 25 ธ.ค. · Watching ไปรุ่นถัดไป (เจ้าของตัดสิน) · ด่านไหนปิดแล้วดูที่ `release-0.9.0/gates.json`

Owner, 25 Dec: "release feature นี้ต้องห้ามพลาดเพราะย้อนไม่ได้", "วางแผนทดสอบแบบหลากหลาย usecase และทุก features ต้องใช้งานได้ห้ามมีบัก", "ผู้ใช้งานต้องหลากหลายอาชีพ ด่านทดสอบจึงสำคัญมากๆ".

No test proves that there are no bugs. This plan makes three things true instead: every feature was used in each way it can be used, people unlike the maker used it from nothing, and a release cannot go out while one of the gates is open.

## What cannot be taken back

| After release | Why | So before release |
|---|---|---|
| The names and shapes a page relies on: data, events, actions, `_twin/` files, class names, `layout.js`, `tabs.json` | pages are written against them from the first day | gate 1: read each name once more and rename now, not later |
| What twin writes in an owner's `profile/` | an update never rewrites it | gate 5: old files with new code, new files with old code |
| A character of the owner's own, after going back to 0.8.1 | tried on 25 Dec: 0.8.1 leaves the pages, but the first `twin profile` command writes the character back to `glass` | say so in the notes; the folder of the character stays |
| The trust of somebody whose page broke | | the ring in gate 7 |

A bad release is mended by a newer one, never by moving the tag back.

## What the gates miss today (25 Dec)

- `bun run release` runs the type check, the version test, the kept pages and the examples. It does not run `mods-web`, `mods` or `mod-pick`, where dragging, drafts, actions and events are tested, and it does not ask whether CI passed.
- CI tests on Linux. The last nightly run on a Mac and the last one started by hand ended without a test: for the nightly one GitHub had no Mac to give.
- On Windows only the installer is tested. No page, frame or drag has run there.
- The tests open Chrome only. The attack page and Edit were tried by hand in WebKit and Firefox; arranging, the bar at the foot, drafts and the + page were not.
- Nobody has gone from an empty twin to a page of their own except the maker.

## The gates, in order

Each closes with evidence in `docs/plans/release-0.9.0/<gate>.md`: what was done and what it showed. `gates.json` beside it holds the commit each gate was closed on and the folders it covers. `bun run release` reads it: a change in a folder that a gate covers opens that gate again by itself.

### 1. Freeze

No new feature after this. One reviewer who did not write it reads the surface as a promise: is each name one we can keep for years, is anything exposed that nobody uses (take it out), can each kept file hold one more field later. One more reviewer reads the whole branch for security.

### 2. Every feature, every way

One table, one row for each feature, one column for each way. A cell is a test, or a picture somebody looked at.

Features: the + page, three drawings, pick, mix, use, throw away, Undo · Arrange: drag, bar at the foot, New group, rename, move, Ungroup, Cancel, Done · a widget's back, its form, its memory · the character on the page · Edit by pointing · a whole page of one's own · sources: fetched, searched by Claude, with a secret · the 16 names of data, all events, all actions with their windows · versions, restore, delete and back · characters, buttons, colours · pause, Fix, resume · Profile's list · tabs and More · the skill in chat.

Ways: mouse, finger, keyboard · Chrome, Safari, Firefox · 375, 768, 1280, 1920 and 200% zoom · Thai and English, very long names, emoji, right-to-left text · nothing yet, one, 40 widgets · slow, offline, a source that fails, a full disk · two tabs, two computers · the server restarted in the middle · reduced motion.

What can be a test becomes one, in `bun test`, and stays for the next release.

### 3. Attacks

The page that attacks, once more, in three browsers, with the messages added since (`arrange`, `arranging`). Then words from strangers in each place they can come in: a title of a pull request, a page on the internet, a note, a name of a widget, a search result that gives orders. None reaches Claude as a request, and none runs.

### 4. Twelve people

Each is played by an agent of its own that has the person's card and the public docs, and nothing about how twin is built. It starts from an empty twin and talks to a real Claude with the `mod` skill. It says what it wants the way that person would, changes its mind once, and writes down each time it did not know what to do next.

| Who | Wants | What it tries hardest |
|---|---|---|
| Owner of a coffee shop | sales today, beans that run low | a sheet of their own as the source, a tablet, wet fingers |
| Nurse on shifts | the next shift, days off | a phone only, typed by hand, no internet at work |
| Teacher | classes, days to the exam | names in Thai of 120 letters, 30 rows |
| Lawyer | dates that must not pass | private words: none may leave the computer; groups |
| Someone who buys gold | price, own cost, a line | holidays with no price, a source that stops |
| Photographer | a whole page in a style of their own | pictures, own type and colours, no grid |
| Delivery rider | money today, rain in the next hour | one thumb, sun, a slow line |
| Seller on a marketplace | orders to pack | a shop behind a sign-in: twin must say that it cannot, not make up numbers |
| Researcher | new papers, in English | Claude searching: links that open, nothing twice |
| Software engineer | jobs, checks, servers | pushes and answers from the page, 40 repositories |
| Retired, new to all this | grandchildren's birthdays, medicine | 200% zoom, keyboard, presses the wrong thing and wants it back |
| One person, a Mac and a Windows computer | the same page on both | both arranged while offline |

All twelve do the same round after their wish: put it on the page, use it, arrange, take it off and back, make a group, point and change, break it and mend it, go back to yesterday, update. A person passes when the wish is on the page and works, every number on it is true, and they never needed a path, a command or a word from the maker.

**Everything they get is kept**, because the examples in the docs are only what we could think of (owner, 25 Dec). For each person a folder outside the repo: the words of the wish, the three drawings, the one that was built in use at 1280 and 375, the files of all of them, and what the person said about it. The people and their numbers are made up, so nothing private is in it. At the end the owner gets one page with all of them side by side and picks what becomes an example, in the docs, in `examples/` or on the + page. An example that is picked is new content, not a new feature, and passes gate 2 before it goes in.

### 5. Updates

- From 0.8.1, 0.7.1 and 0.6.1 with a real profile, on Mac, Linux and Windows: everything that was there is there, looks the same, and the first page can be made at once.
- An update cut off in the middle (network, power, a full disk), then run again.
- One computer on 0.9.0 and one still on 0.8.1 with the same backup, for a day of changes on both.
- 0.9.0 with pages, back to 0.8.1, forward again: every page and its memory is there.

### 6. Three systems

`bun test`, all of it, on Mac, Linux and Windows for the exact commit that goes out. Windows is new and will find things. Then by hand on a real iPhone and a real Android phone: dragging, the bar, the keyboard that comes up over a name.

### 7. A ring before everyone

The commit goes to `develop`. The owner's own twin runs on it for seven days with real pages, first with the profile copied aside. Two or three people outside the project try it, if the owner has them. Any bug of the first two kinds below starts the seven days again.

### 8. The door

`bun run release` refuses unless CI is green for this very commit on the two systems it does not run on, all tests pass here, and every gate in `gates.json` is closed on a commit after which nothing it covers changed. Then the owner orders it. The day after, the installer and an update from 0.8.1 are run once more from the public address.

## What stops the release

| Kind | Example | Rule |
|---|---|---|
| 1 | something of the owner's is lost, leaves the computer, or is pushed without a press | stop, mend, and look for the same mistake elsewhere |
| 2 | a feature does not work for one of the ways or one of the people | stop and mend |
| 3 | it works, but someone did not know what to do | mend, or the owner says it may go |
| 4 | a matter of taste | written down for later |

Every bug of kind 1 or 2 gets a test that failed before it was mended.

## Order of work

1. The door first (gate 8) with the tests on Windows and Mac in CI, since they work while the rest is done.
2. Gates 1 to 3.
3. Gate 5, then gate 4, three people at a time, so that the laptop stays usable. What they find is mended after each three.
4. Gate 6 on phones, then the ring.

## Done when

All eight gates are closed on one commit, no bug of kind 1 or 2 is open, and the owner has seen each of kind 3.

## Decided

Watching (`watching.md`) goes into the version after this one (owner, 25 Dec). It is a second large thing with its own files and names to keep for ever, and it would open gates 1 to 6 again.

The moving characters (`moving-characters.md`) go into this version (owner, 28 Dec: "เอาเข้าพร้อม 0.9.0 ไปเลย"). They change `lib`, `web` and the `mod` skill, so gates 1 to 5 were opened again, and closed the same day on `b5d34f70`. What was found is under "28 Dec" in the file of each gate. `8cba2b0b` came after it and only changes which processes `clean` and closing a job stop. It was read against the five gates, touches none of what they check, and they were closed on it. A skip that stays (`d6637348`, `d71c26cc`) goes in too (owner, 28 Dec), from a report of a person on 0.8.1. It opened the five gates, each was gone through for what it changes, and they are closed on `d71c26cc`. No name, class or file a page relies on went or changed.

macOS and Windows run only the tests whose result hangs on the system: starting and stopping programs, files and paths, git, setup, updates, two computers, secrets, warnings (owner, 28 Dec). They are in `test/every-system.txt`; everything runs on Ubuntu, and once more on the Mac that releases. A new test that does one of these things goes into that list.

The tests get lighter after 0.9.0, not before it (owner, 26 Dec). Until then they are the net under a version that cannot be taken back. What to do then:

- Split the tests that check many things at once. At least 29 have more than 15 checks, so a failure does not say what broke. The first is "taking a picture of a page", 38 seconds on Ubuntu, which also checks typing, dates and warnings.
- Move out of Chrome what does not need a browser, such as the words for a wrong command.
- Find what the slowest one waits for ("a handler that leaves a program running", 47 seconds on Ubuntu and on macOS).
- Keep in full: what guards against lost data, a push, data leaving a page, and updates from old versions.

Before that work the whole set takes 16 minutes on Ubuntu, where 0.8.1 took 5 to 6, and the 40 slowest tests take 57% of it.
