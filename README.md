<p align="center">
  <a href="https://ga-mo.github.io/twin/"><img src="site/public/favicon.svg" width="80" height="80" alt="twin"></a>
</p>

<h1 align="center">twin</h1>

<p align="center">
  <b>Your own agent, inside Claude Code.</b><br>
  It knows what is pending, decides the way you do,<br>
  and asks before it does anything you have not trusted it with.
</p>

<p align="center">
  <a href="https://ga-mo.github.io/twin/"><img alt="Website" src="https://img.shields.io/badge/website-ga--mo.github.io%2Ftwin-1a73d9?style=flat-square"></a>
  <a href="https://ga-mo.github.io/twin/docs"><img alt="Docs" src="https://img.shields.io/badge/docs-English%20%C2%B7%20%E0%B9%84%E0%B8%97%E0%B8%A2-1a73d9?style=flat-square"></a>
  <a href="CHANGELOG.md"><img alt="Version" src="https://img.shields.io/github/v/tag/GA-MO/twin?sort=semver&label=version&color=1a73d9&style=flat-square"></a>
  <img alt="Bun 1.3+" src="https://img.shields.io/badge/bun-1.3%2B-555?style=flat-square&logo=bun&logoColor=white">
  <img alt="macOS, Linux, Windows" src="https://img.shields.io/badge/macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-555?style=flat-square">
</p>

<p align="center">
  <a href="https://ga-mo.github.io/twin/"><b>Website</b></a> ·
  <a href="https://ga-mo.github.io/twin/docs/install">Install</a> ·
  <a href="https://ga-mo.github.io/twin/docs">Documentation</a> ·
  <a href="README.th.md">ภาษาไทย</a>
</p>

<br>

<a href="https://ga-mo.github.io/twin/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset=".github/readme/hero-dark.webp">
    <img alt="A Claude Code session in the my-twin folder. The brief lists what needs you, the agent answers what's pending, and an approval card waits above the prompt." src=".github/readme/hero-light.webp">
  </picture>
</a>

<p align="center"><a href="https://ga-mo.github.io/twin/"><b>See the whole tour on the website →</b></a></p>

---

twin is a repository you clone once. Open it in Claude Code (the Code tab in Claude Desktop, or `claude` in a terminal) and the session is your agent. It has read your meetings, projects, notes and running work before you type. It loads who you are from files only you own. It sends code work into your other repos as workers that cannot collide with what you are doing.

Nothing runs in the cloud. There is no daemon and no database, and the [web page](#see-everything-at-once-in-your-browser) is served from your own machine only while you keep it open. Your identity, notes and journal stay on your machine and never reach the repo you pull updates from.

## Every session starts with a brief

Small collectors (calendar, projects, notes, runs, dependency advisories, disk, a daily news radar, a daily look at its own repeated mistakes) read your day in the background. When a session opens, one hook ranks what they found into a short list, so the first answer comes from your day instead of an empty context. Turn each collector on or off.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/brief-dark.webp">
  <img alt="A sample brief. Each line is tagged with the collector behind it: calendar, runs, notes, disk, projects, deps." src=".github/readme/brief-light.webp">
</picture>

## It learns how you decide

Type `onboard` on day one. With your yes, it reads your past Claude conversations, your claude.ai export or your commits, and proposes rules from what you actually did, one at a time, each with the quote it came from. With little history, it asks about real recent situations instead, five at a time. What it may do alone is set per category of work, and red lines are asked directly, never guessed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/learn-dark.webp">
  <img alt="Onboard proposes a rule with the quote it came from and four answers. Beside it, the autonomy ladder from Watch to Silent, with every category starting at Ask." src=".github/readme/learn-light.webp">
</picture>

## It works in your other repos, and stops where you would

"Fix X in Y" starts a headless worker in its own git worktree and branch, so the files you have open stay as they are. A pre-push hook lets it push only its own branch. A worker that changed UI without clicking, or code without trying inputs, gets one more check turn before it reports. Production has no approve button.

What needs you waits above the prompt, drawn the same in Claude Desktop and in the terminal.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/band-dark.webp">
  <img alt="The status band in Claude Desktop and in the terminal: an approval card and a question card with their buttons, then the status line." src=".github/readme/band-light.webp">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset=".github/readme/panel-dark.webp">
  <img align="right" width="340" alt="The /twin pane: two cards waiting on you, a run waiting in another session with Take here, a run in progress with its subagents, and one done." src=".github/readme/panel-light.webp">
</picture>

### Every run, in one pane

Press **Open** on the band or type `/twin`. A pane beside the chat lists:

- what waits on you, with the same buttons as the band
- what waits in other sessions, with **Take here** to move it into this one
- what is in progress, with each subagent and what it is doing
- what is done

[How the band and the pane work →](https://ga-mo.github.io/twin/docs/daily-use)

<br clear="right">

### See everything at once, in your browser

Press **Web** on the band above the prompt or in the `/twin` pane, or type `/twin-web`. It starts the page if it is not running and opens it in your browser. The page's server closes itself 30 minutes after you close the last page.

From a terminal, `bun twin.ts web --open` does the same. `bun twin.ts web` prints the address and runs until you press Ctrl+C. `bun twin.ts web --stop` closes it, however it was started.

- **Live**: you, one face per chat, the workers it sent and the agents each worker sent, on a board you can drag and zoom. It updates by itself, and a job that waits shows its question and buttons on its card. Open a job to read the brief it got
- **Projects**: what waits in each project, its jobs over 30 days and what is next
- **Notes**: what is due, what is recent, and search over every note. Mark them done or drop them, one or many at a time, with undo; nothing is ever deleted. Pictures, video and sound kept with a note show inside it
- **Growth**: whether the agent is getting better week by week, which of its mistakes to fix next, and every answer it gave for you with the question it was asked
- **Profile**: what is connected, how often each skill was used, what the agent may do, who it thinks you are in full, and when your notes and code were last saved to git. Pick how the characters look here, Glass or Candy

The version you run is at the top right of every page. When a newer one is out it turns into an **Update** button that says what changed before you press it.

Answers go to the worker five seconds after you press, so you can undo. The page listens only on this computer and refuses requests from other websites. Another account signed in to the same computer could open it, so on a shared machine close it with `--stop` when you are done.

## Quick start

You need [Bun](https://bun.sh) 1.3 or later, [Claude Code](https://code.claude.com) logged in, and git. pstack, Baton and macOS are optional.

```bash
curl -fsSL https://ga-mo.github.io/twin/install.sh | sh
```

On Windows, in PowerShell: `irm https://ga-mo.github.io/twin/install.ps1 | iex`. The installer checks git, installs Bun and the `claude` command when they are missing, clones twin to `~/my-twin`, and runs setup. Run it again at any time to update. To do the same by hand:

```bash
git clone https://github.com/GA-MO/twin.git my-twin
cd my-twin
bun install
bun twin.ts setup
```

`setup` asks for your agent's name, writes `profile/twin.json`, links your mode skill, adds one SessionStart hook (your existing hooks stay) and one import line to `~/.claude/CLAUDE.md` that loads your mode into every session, schedules `sync` every 10 minutes and `daily` at 08:30 with launchd, cron or Task Scheduler, and ends with doctor tiers 1 and 2. Running it again converges to the same state. Use `--scope project` to keep the hook and skill inside this repo only, `--no-schedule` to skip the schedule, and `--no-doctor` to skip the checks.

### Check that it works, and see the version

```bash
bun twin.ts doctor       # tier 1: is this computer ready, a few seconds
bun twin.ts doctor 2     # a tiny job for a worker in a throwaway repo, all removed after, about 1-2 minutes
bun twin.ts doctor 3     # after onboard: three rules you confirmed, tried on new situations
bun twin.ts --version    # the version you run
```

Each check reads ✓ passed, ⚠ warning or ✗ failed, and every one that is not ✓ has a `fix:` line that says what to do. Tier 2 never touches your projects and never shows up in your runs or audit. While the latest run of a tier has a failing check, the brief shows a ⚠ line until that tier passes. `bun twin.ts update` says which version it moved from and to, and what changed in at most five lines from [CHANGELOG.md](CHANGELOG.md).

Then open the folder in Claude Desktop's **Code** tab (or run `claude` in it) and type `onboard`.

Never used a terminal? [Install](https://ga-mo.github.io/twin/docs/install) is three steps on Mac and Windows: get the Claude app, paste one line, open `my-twin`.

## Everyday use

| Type in Claude Code | You get |
|---|---|
| what's pending | an answer from the brief |
| remember … / remind me … | a note in `notes/` |
| a pasted meeting | decisions, your actions, work to hand off |
| fix X in &lt;project&gt; | a worker in that project's worktree that reports back |
| feedback: … / improve | changes to how the agent works and who it thinks you are |

`bun twin.ts` with no arguments lists every command. Tell it what it got wrong and `improve` turns that into changes. The number it watches is the share of handed-off work you never had to touch again.

## Your data

`profile/`, `notes/` and `journal/` are yours and gitignored. Every hour `sync` snapshots them into the local ref `refs/twin/backup` (not a branch). To back up off the machine, add a private remote named `backup` and it is pushed there as `twin-backup`, never to `origin`. Images and video in `notes/` (screenshots and recordings) are left out of the snapshot, so copy those yourself if you need them on another machine; images in `profile/` are kept. API keys and tokens go in the OS secret store with `bun twin.ts secret <name>`, never in a file.

Read [Your data](https://ga-mo.github.io/twin/docs/concepts/your-data) for moving to a new machine and cleanup.

## Learn more

- [Concepts](https://ga-mo.github.io/twin/docs/concepts/identity): identity, the brief, dispatch, extending it with your own commands and collectors
- [CLI reference](https://ga-mo.github.io/twin/docs/reference/cli)
- [Design](https://ga-mo.github.io/twin/docs/design): why it is built this way, with the measurements behind each decision ([docs/design.md](docs/design.md) in the repo)

## Docs site

The site lives in [`site/`](site): Fumadocs on React Router and Vite, English and Thai, built to static files and deployed to GitHub Pages by [`.github/workflows/pages.yml`](.github/workflows/pages.yml). The README images are screenshots of its home page, in [`.github/readme/`](.github/readme).

```bash
cd site
bun install
bun run dev      # http://localhost:5173/twin/
bun run build    # static site in site/dist
bun run preview  # serve site/dist the way GitHub Pages does
```
