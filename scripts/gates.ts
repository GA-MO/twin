import { z } from "zod";

export const Gates = z
  .array(z.strictObject({ gate: z.string().min(1), covers: z.array(z.string().min(1)).min(1), closedOn: z.string().regex(/^[0-9a-f]{7,40}$/).nullable() }))
  .min(1);
export type Gate = z.infer<typeof Gates>[number];

export type ChangedSince = (commit: string, paths: string[]) => Promise<string[] | null>;

export async function openGates(gates: Gate[], changedSince: ChangedSince): Promise<string[]> {
  const why = await Promise.all(
    gates.map(async ({ gate, covers, closedOn }) => {
      if (closedOn === null) return `${gate}: not closed`;
      const changed = await changedSince(closedOn, covers);
      if (changed === null) return `${gate}: closed on ${closedOn}, which is not in this branch`;
      return changed.length ? `${gate}: closed on ${closedOn.slice(0, 7)}, and ${changed.length} files it covers changed since (${changed.slice(0, 3).join(", ")}${changed.length > 3 ? ", …" : ""})` : null;
    }),
  );
  return why.filter((w) => w !== null);
}

export const SYSTEMS = ["ubuntu", "macos", "windows"] as const;
export const CiJobs = z.array(z.object({ name: z.string(), conclusion: z.string().nullable() }));

const SYSTEM_OF: Partial<Record<NodeJS.Platform, (typeof SYSTEMS)[number]>> = { darwin: "macos", linux: "ubuntu", win32: "windows" };

export const missingSystems = (jobs: z.infer<typeof CiJobs>, testedHere: NodeJS.Platform): string[] =>
  SYSTEMS.filter((system) => system !== SYSTEM_OF[testedHere] && !jobs.some((j) => j.name === `test (${system}-latest)` && j.conclusion === "success"));
