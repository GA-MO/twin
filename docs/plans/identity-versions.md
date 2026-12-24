# Identity versions: name what the backup already keeps, compare it, take one part back

ค้าง: Phase 2 (ผูกรุ่นกับผลงาน ใน identity log และหน้า Growth) หลัง Phase 1 ใช้จริงแล้วอย่างน้อยหนึ่ง improve

Owner, 23 Dec, after the mode was cut by 44%: "แล้วสิ่งที่เคย improve ไปก่อนหน้านี้จะยังอยู่ไหม" → "ตัวตนควรเก็บ version ได้คิดว่าไง" → "ใส่ plan".

## Evidence

- The history is already there. `refs/twin/backup` holds 14 commits from 2026-10-28 to 2026-12-23 that changed an identity file, and the full mode from before the cut is in it (21,625 characters, commit 0cde153).
- Nobody can read it. Every commit is named `daily <date>`, so finding what a version was means running git on a hidden ref and diffing by hand.
- The reason exists, in another place. An `improve:` commit says why, but `profile/` is gitignored, so for a profile-only improve that commit is empty and nothing links it to the files it is about.
- Versions between two hourly snapshots are lost. On 23 Dec the identity was cut, corrected after a review, then given two phrases back; the first two states share one snapshot, so the first cut cannot be read any more.
- Checking that nothing was lost in the cut took an independent reviewer and a hand comparison. It found six dropped or blurred instructions, and a second look found two more.

## What a version is

One state of the four files that make the identity: `profile/mode/SKILL.md`, `rules.json`, `red-lines.json`, `autonomy.json`. `coverage.md` and `interview.md` are not in it: they record what the agent knows, not how it acts.

A version is a commit on `refs/twin/backup` where any of the four differs from its parent. There is no second store and no version number: a version is named by its date, its reason and its short hash. A semantic number would need a judgment on every edit and would tell the owner less than the date and the reason.

## Phase 1: save, list, compare, take back

**Save.** The backup commit gets a message that says what changed.
- `improve:` commits: once the gate passes, the commit-msg hook saves a version with the commit's subject as its reason. It is a local save, no network inside a commit hook; the hourly backup pushes it. When the save fails, the commit still goes through and the hook prints one line: a version is a convenience, not a gate.
- Any other change (`onboard`, a quick correction): the next hourly snapshot catches it, and its reason is worked out from the diff: `rules +no-borders ~chrome-only · prose Verify, Talk`. Nobody has to remember to write one.
- The 14 old versions show the same worked-out reason. Their commits are not rewritten: other computers share this ref.

**Read.**
- `bun twin.ts identity log`: newest first, one line each: date, reason, size of the mode, short hash.
- `bun twin.ts identity diff <version> [<version>]`: against what is live now when only one is given. By entry, not by line: rules, red lines and autonomy by `id` (added, removed, changed old → new), prose by `## ` section.

**Take back.**
- `bun twin.ts identity restore <version> <part>`: one part, a rule, red line or category `id`, or a prose section title. The rest of the live identity stays.
- `bun twin.ts identity restore <version> --all`: the four files. It first lists every entry added since that version, because those are what it removes.
- Both save the live state first, then write, then save again with the reason `ย้อน <part> จาก <date>`. History only grows.
- A restored rule gets `confirmed` today, since the owner asked for it back.
- Rules, red lines and categories from before 2026-12-23 may hold an exception in `why`, which sessions no longer load. Restoring one prints its `why` and says so.
- An unknown version, an unknown or ambiguous part, or a restored file that does not parse is refused with what to type instead, and nothing is written.

The owner asks in words ("เอากฎวิดีโออันเก่ากลับมา", "ตัวตนเปลี่ยนอะไรไปบ้าง") and the agent runs these. The `improve` skill gets one line: on "แย่ลง", start from `identity diff` and take back the entries the owner picks.

Not in: a web page (Phase 2 adds to the Growth page), branches of an identity, trying two identities side by side, and rewriting old backup commits.

**Files.** `lib/versions.ts` (list, compare, restore), `lib/backup.ts` (a message on `commit`, an exported local save under the same lock), `lib/evalgate.ts` (save after a pass), `twin.ts` (`identity log|diff|restore`), the `improve` skill, `docs/design.md`, the CLI reference on the site in both languages.

**Check before building.** The ref also holds merges from other computers (`lib/backup.ts`, `merge`). A merge that brings in another computer's identity edit is a version, and one that changes nothing in the four files is not: list by comparing the four blobs along the history, and settle in a test with two computers what order the lines come in.

Done when:
- `identity log` on this machine lists the 14 old versions with a readable reason each, and one real `improve:` commit adds a line with its subject.
- `identity diff 0cde153` names the entries and sections changed since 2 Dec, checked against `git diff` on the ref.
- On a copy of the repo: a rule deleted on purpose comes back with `restore <version> <id>` while a rule added after that version stays; `--all` returns the four files byte for byte; the state from before each restore is still in the log.
- Refusals above are tested, and so is a save while another backup holds the lock.
- `bunx tsc --noEmit -p .`, `bun test` and the eval gate pass.

Size: กลาง. One run, one reviewer.

## Phase 2: which version did better

`identity log` shows the audit's verdict beside each version: the share of handed-off runs the owner never touched again, 7 days before and after. The audit already works this out per improve round, so this joins two lists and measures nothing new.

One limit has to be on the line: a verdict is about the week, not only the version. When the main model or the Claude Code version changed in the same window, the line says so instead of giving credit. The 23 Dec cut is already such a case: the main model changed to claude-opus-5-6 on 22 Dec.

**On the Growth page.** Owner, 24 Dec: "ต้องแก้ ui web ไหม" → "ใส่ plan". The page already lists each improve round with its result before and after, but not what the round changed, so the result and its cause are in two places.
- Clicking a round on the Trend view opens a card like the one a lesson opens there, with what changed in it: each rule, red line, autonomy level or prose section, old text beside new. A changed autonomy level or red line comes first. No new page, no new entry in the menu.
- What a round changed is the identity just before its first commit against the identity at its last one. Rounds from before versions had names are matched by time, so their list may hold an edit made the same day outside the round; the card says so for those.
- A round that changed only engine code says nothing about the owner changed, and lists its commits.
- The page only shows. Taking a part back stays in chat, where the agent can say what else it touches; there is no button for it.
- The model-change note above appears here too, beside the result.
- Before building: one still of the opened card with the real 23 Dec round (11 rules, 5 red lines, 3 levels and 17 sections changed), the longest case there is, for the owner's yes.

Done when: a version older than 7 days shows its verdict, a newer one shows the days left, and the 23 Dec version carries the model change beside its verdict. On the Growth page the 23 Dec round opens to the same entries as `identity diff`, an engine-only round says so, and the card is checked in Chrome at 375, 768 and 1280.

Size: กลาง. One run, one reviewer.

Stop here unless it is used. If nobody has run `log`, `diff` or `restore` in the 30 days after Phase 1, Phase 2 is dropped.

## Progress

- 23 Dec: plan written. Nothing built.
- 23 Dec: Phase 1 built on the owner's "ทำ Phase 1". Differences from the plan: `--all` stops at the list of entries it would remove and needs `--yes`; an `improve:` names its version even when the hourly backup already took the files; `receive` keeps local commits whose changes were undone; a name that is there twice is refused. On this machine `log` lists 15 versions, and `diff 0cde153` names the same 11 rules, 5 red lines and 3 categories as a separate comparison of the JSON in git. Restore was tried on a sandbox copy of the real identity. One independent review: no blocker, two ways a restore could drop live text, both fixed with a test that fails without the fix.
- 24 Dec: Phase 2 gained the Growth page. Nothing of it built.
