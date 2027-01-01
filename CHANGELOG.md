# Changelog

What changed for you in each version of twin, newest first. `bun twin.ts update` shows the lines between your version and the new one.

## 0.9.3 · 2027-01-01

- An improve leaves nothing behind on Windows. The check before it added two jobs to Task Scheduler each time, and they kept failing after it was done. Jobs from before stay: ask your agent to remove the ones that point to a `twin-update-` folder. Thanks to reetoto, [#3](https://github.com/GA-MO/twin/pull/3).
- A widget keeps its looks to itself. Before, the style of one could also change the name under it, the button that takes it off or your character.

## 0.9.2 · 2026-12-29

- The check before an improve can now pass on Windows. It stopped every time there, so what you taught your agent could not be saved. It takes 10 to 25 minutes on Windows, in the background. Thanks to reetoto, [#2](https://github.com/GA-MO/twin/pull/2).
- A widget says in plain words why its numbers are old. You read "no connection" or "it took too long to answer" instead of an error from the computer.
- A widget you catch while it moves stays under your pointer. Before, it could jump away from where you held it.
- Your agent asks before it goes on with a left-over draft. When a page has a draft that no chat is working on, you decide if it goes on with it or drops it.
- The docs have more ideas for a page of your own. Copy one of nine widgets or eight characters, and see how to have a character of your own: [Your own pages](https://ga-mo.github.io/twin/docs/own-pages).

## 0.9.1 · 2026-12-29

- Pictures and video in your notes are backed up too. They go to your private GitHub backup and to the other computers you joined. It starts by itself when you have a `backup` remote on GitHub and `gh` is signed in. Update twin on each of those computers.
- Two chats no longer mix up the widgets you pick from. When another chat is already drawing for the same page, your agent tells you what you are choosing there, and can bring it over.
- A page with a large widget fits your screen. Before, it could run past the bottom, so you had to scroll. It also keeps its size while you drag a widget.
- A topic you skipped in onboard can come back. Tell your agent it may ask about it again, and it returns to the daily questions.
- twin no longer leaves Chrome's temporary files on a Mac. Each picture it took of a page left a few folders behind.

## 0.9.0 · 2026-12-28

- Make a page of your own. Press **+** and say what you want to see, like the gold price or the days until a trip. Your agent draws three widgets, and the one you pick is built. Drag them, group them, point at one to change it, or go back to an earlier version.
- Ask for your own character, buttons and colours. An update does not break what you made. If you go back to 0.8.1, your pages and your character's files stay, but the character turns into Glass until you pick it again on 0.9.0.
- Every character moves in soft 3D. All nineteen turn, hop and squash a little, and stay still if your computer is set to reduce motion.
- Unfinished work goes back before it reaches you. When the independent check finds something missing, the worker gets one more turn to fix it, and you see how that ended.
- Fixes for Windows, onboard and the daily cleanup. Claude installed with npm works on Windows (thanks to reetoto, [#1](https://github.com/GA-MO/twin/pull/1)), a topic you skip in onboard stays skipped, and the cleanup no longer stops a job that is still going.

## 0.8.1 · 2026-12-24

- Three new animals to choose from. Pick an alpaca with a cactus, a capybara with a yuzu, or a cat with a goldfish, under Change character on Profile.
- The cat has big eyes that watch your pointer. They look around while your agent works, and stay still if your computer is set to reduce motion.

## 0.8.0 · 2026-12-24

- Your agent works in the language you write in. The brief, notifications, commands and the orders it sends to workers are in English or Thai, whichever you use. Set it yourself with `bun twin.ts profile language=en`.
- Notes say where they stand. The ones that need you come first, then the ones that wait for others. Open one to see who it waits for, the next step, and what happened so far.
- A note can hold steps, choices and flowcharts. Tick a step on the page, pick between options shown side by side, and open pictures, PDFs, tables and linked notes in place.
- See how far a fix has gone. A note that names a commit shows which of your project's branches have it, and whether somebody saw it work there.
- Growth shows what you taught your agent. Each thing is a dot that moves closer once it sticks. Press one for its story, and take a remark off the page when it was never a lesson.

## 0.7.1 · 2026-12-24

- Four new characters to choose from. Pick a rice ball, a pudding, a whale or a robot cat, each with its own worker, under Change character on Profile.
- No character has a mouth any more. Their eyes show how they are doing, and the axolotl and both robots were redrawn to match.
- The triangle characters are rounder. Glass, Fluffy, Jelly and Blocks now have the soft corners of Candy.
- The bunny and the chick are gone. If you had picked one, your agent goes back to Glass and everything else stays as it was.

## 0.7.0 · 2026-12-24

- Choose from twelve new characters. On Profile, press Change character to pick a bunny, a robot, a ghost and more. Each one brings its own workers. Yours stays as it is until you change it.

## 0.6.1 · 2026-12-24

- Updating is easy to follow. The panel lists what is new in short lines, the button stays in view on a small screen, and after the update the page tells you what changed.
- A new version introduces itself once. Press Later and it waits at the top right.
- Your agent and its workers are on every page. What it decided for you reads as a conversation, and project cards, job details and jobs on a note show the worker and how it is doing.
- A card on Live no longer falls behind its job. It could show an old state for up to a minute when the job changed at the moment it was read.

## 0.6.0 · 2026-12-24

- Live says what each worker did last. The card also says how long ago, and jobs you send from now on show the step they are on and a bar, such as 2 of 6.
- See how often your agent answered for you. A number on the line to a job counts its answers and approvals. Press it to read them, in orange when you changed one later. This needs your yes to reading Claude Code chats.
- Your agent's identity has versions. Run `bun twin.ts identity log` to list them with the reason for each, `identity diff` to see what changed, and `identity restore` to take back only the part you name.
- Not now takes any card off the band. Close job is only in the side panel. Type `/reload-plugins` in an open chat to see it.
- Every session starts lighter. Your rules load without the reasons behind them, which stay in your files. On a Mac, the daily cleanup also clears copies of itself that Chrome leaves behind.

## 0.5.1 · 2026-12-23

- A finished job on the band offers the branch it goes to next, read from git: develop first, then the test branches your project has, such as uat and sit. It used to say Ship UAT for every job, even in a project without a uat branch.
- Not now takes a finished job off the band without closing it. The job waits under Set aside in the side panel and comes back when it has something new, or when you press Put back.
- The button that ends a job is now called Close job, and for a finished job it is only in the side panel. Type `/reload-plugins` in an open chat to see the new buttons.

## 0.5.0 · 2026-12-23

- Live shows every open chat that waits for you: a question, a plan to approve, a step that needs your OK, or an error that stopped it. One press opens that chat in the Claude app. This needs your yes to reading Claude Code chats.
- A question stays on the page until you answer it, even when an agent reports back in the meantime.
- A job that finished after its chat closed now asks you to land or close it, and a job that was stopped partway says so instead of showing an empty question.
- Two computers, Mac or Windows, can share one identity, notes and journal through your private backup repo: `bun twin.ts machines join <url>` on the second one.

## 0.4.1 · 2026-12-23

- The web page has its own guide on the docs site, with a picture of all five parts and what you can press in each.
- The README and the website's home page now show the web page, with Live moving.
- On Projects, a project with nothing written down lines up with the others.

## 0.4.0 · 2026-12-22

- twin has a web page on your own computer: press Web on the band, type `/twin-web`, or run `bun twin.ts web --open`. Live shows every chat, its workers and their agents, and you can answer a waiting job there.
- Projects shows what waits in each project; Notes searches every note, shows its pictures and video, and marks notes done or dropped with undo.
- Growth shows whether the agent is getting better, what to fix next and every answer it gave for you; Profile shows its connections, skills, permissions and who it thinks you are.
- The version is at the top right of every page, and becomes an Update button when a newer one is out.
- Open on the band brings the side panel back when it was hidden or folded, and a new idea follows a playbook for its kind of work.

## 0.3.0 · 2026-12-10

- With pstack installed, workers run the skills their playbook and Size call for (how, why, architect, tdd, blast-radius, typescript-best-practices); a required skill with no trace in the transcript gets one more turn. Without pstack nothing changes.
- A project with its own verification skill (`.claude/skills/verify/`) has every worker that runs the app use it, and the brief flags skills that fall behind the code or projects that should have one.
- `bun twin.ts audit steps` shows how often each skill really ran.
- The radar reads 26 frontend feeds in a new Web group and shows 40 summaries.

## 0.2.0 · 2026-12-09

- `bun twin.ts audit steps` shows how many workers listed every step of their playbook.
- `bun twin.ts audit steps` flags deslop and no-comments steps ticked done with no trace of running them, naming example runs.

## 0.1.1 · 2026-12-08

- The README shows the latest version, and each new version is released with its changelog in both languages.

## 0.1.0 · 2026-12-08

- twin has a version number: `bun twin.ts --version` prints it, and the brief names the new version when one is out.
- `bun twin.ts doctor` checks that twin is ready and says how to fix each thing that is not.
- `bun twin.ts doctor 2` sends a tiny job to a worker in a throwaway repo, to prove handing off work runs on this computer.
- `bun twin.ts doctor 3` tests three rules you confirmed against new situations and says whether twin followed each one.
- onboard asks with buttons to tap where the Claude app shows them, and with numbered options where it does not.
