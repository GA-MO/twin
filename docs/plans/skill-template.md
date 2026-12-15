# skill-template: a living template for AI skills and tools, and playbook D becomes "AI skill or tool"

Owner, 15 Dec: "หลังๆผมไม่ได้ทำ npm lib แล้วจะเน้นไปทำ skill ai หรือ tools ai มากกว่า" → "เอาทำเอาเลย".

## Why

- 5 repos in two months ship a skill or an AI tool: isokit (6 Nov), asciikit (5 Dec), baton, prime, claude-mods. Each has `.claude-plugin/marketplace.json` and a `skill/` folder.
- isokit and asciikit share one shape (`skill/` with SKILL.md, lib, examples, tests · a showcase site · a release zip · a README image script · a banned-names check), and each wrote those scripts again (`zip.sh` vs `zip.ts`, `readme-svg.ts` vs `readme-img.ts`).
- `state/patterns`: "write a pretty open-source README and cut a release" was asked 10 times in 5 days.
- asciikit tested its skill with three hand-run blind runs. gamo now has a trigger eval and a judged behaviour replay (`evals/triggers.ts`, `evals/replay.ts`, `docs/plans/playbooks.md`) that a skill repo can carry on its own.
- Playbook D (npm library) has no template and no current work.

Not in: claude-mods (mod plugins, a different shape) and prime (several plugins in one repo). One repo each, no second user of the shape yet.

## What the template holds

Harvested from isokit and asciikit; invent only where both are weaker.

1. `skill/`: `SKILL.md` (frontmatter that passes the Agent Skills spec), `lib/` strict TS, `examples/`, `tests/`, an optional `bin` for a CLI tool like baton. A sample skill small enough to delete in one commit.
2. Packaging: `.claude-plugin/marketplace.json` + plugin manifest; `scripts/zip` that writes `<name>.zip` from the committed `skill/` and checks its entries (isokit's checks).
3. Evals, standalone (no twin engine): `evals/triggers.json` (prompt → skill expected or not, traps included) and `evals/cases.json` (situation → one pass criterion), run through `claude -p` with the plugin loaded, judged by a model, `--only <ids>` and `--runs 3`, results cached by content hash so only changed cases rerun.
4. README in the owner's open-source style (isokit's): hero image, one-line install per agent, quick start, examples, an "ask your agent to install it" block, and every number with how it was measured.
5. Release: `bun run release` (`--dry` first) bumps the version everywhere it appears, checks the zip, tags, writes the GitHub release with the zip, and publishes the site to Pages when there is one.
6. Banned names: the check reads its pattern from an untracked file (`.banned-names`, gitignored), so the template itself carries no client or vendor names.
7. Site: a light static showcase (asciikit's plain HTML + build script, not isokit's Astro), optional.
8. CLAUDE.md, `docs/design.md` (by the template's 9 sections, trimmed to what a skill needs), `docs/decisions/008-approved-libraries.md`, `bun run check:latest`, like the other templates.

## Playbook D, rewritten

D becomes **AI skill or tool** (an npm package follows the same steps, its README examples as the cases):

1. **Cases first**: trigger prompts (should fire, should not) and behaviour cases with one pass criterion each, before SKILL.md. They are the flow list; the owner locks them. Validate: does an existing skill or tool already do it.
2. **Spike**: a draft SKILL.md, the cases run once, the baseline recorded.
3. Build until every case passes ≥ 2 of 3 runs; triggers all pass.
4. README with measured numbers, release through the template's script. Publishing outside the machine (public repo, marketplace, release) is asked first.

## Phases

1. **Template repo** (run, kind build, size ใหญ่): GA-MO/skill-template private, built in one run by a worker. Done when `bun twin.ts new skill-template <x>` gives a repo where the sample skill's evals run green, `bun run release --dry` passes, and the zip installs in Claude Code.
2. **gamo side** (this repo, improve commit): `docs/playbooks.md` D rewritten, `idea` points D at the template, the D replay case updated, `profile/CLAUDE.md` lists the template, the living-templates note and the weekly bump include it.
3. **Real use**: the next skill or tool the owner starts goes through `idea` D on this template; read the run audit after it.

## Progress

- 15 Dec: plan written.
- 15 Dec: Phase 1 done. GA-MO/skill-template main 19a827c (run 1215-0945-skill-template-base, 20 commits). Sample skill `contrast`; 166 tests; triggers 8/8 at 3 runs each (4 traps), cases 3/3 at 3 runs; a rerun with no change makes 0 model calls; `release --dry` shows 0.1.0 in every file; independent check 11/11.
- 15 Dec: Phase 2 done in the same improve commit as this line. Phase 3 waits for the next skill or tool the owner starts.
