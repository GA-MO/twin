# Changelog

What changed for you in each version of twin, newest first. `bun twin.ts update` shows the lines between your version and the new one.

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
