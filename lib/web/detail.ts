import { existsSync } from "node:fs";
import type { OpenRun } from "./read.ts";
import { summarize } from "../dispatch.ts";
import { briefOf } from "./brief.ts";
import { reportRows } from "./jobs.ts";
import { toHtml } from "./markdown.ts";
import type { JobDetail } from "./types.ts";

const IMAGE = /\.(png|jpe?g|webp|gif)$/i;

export function readPlan({ view, plan }: OpenRun): string | null {
  if (!plan) return null;
  const r = Bun.spawnSync(["git", "-C", view.repo, "show", `${view.branch}:${plan}`], { stderr: "ignore" });
  return r.exitCode === 0 ? r.stdout.toString() : null;
}

export function jobDetail(open: OpenRun): JobDetail {
  const plan = readPlan(open);
  const title = plan?.match(/^#\s+(.+)$/m)?.[1]?.trim();
  return {
    job: open.job,
    brief: briefOf(open.view.id),
    branch: open.view.branch,
    answers: open.answers,
    rows: reportRows(summarize(open.view).report),
    plan: plan === null ? null : { title: title ?? open.plan!.split("/").at(-1)!, html: toHtml(title ? plan.replace(/^#\s+.+$/m, "") : plan) },
  };
}

export function stillFile({ view }: OpenRun, lock: string, option: number): string | null {
  const file = view.report?.locks.find((l) => l.lock.trim().toLowerCase() === lock)?.options[option]?.file;
  return file && file.startsWith("/") && IMAGE.test(file) && existsSync(file) ? file : null;
}
