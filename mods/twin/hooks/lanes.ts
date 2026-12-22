import type { Lane, Run } from '../types'

export const QUIET_MS = 10 * 60_000

export const isQuiet = (run: Pick<Run, 'status' | 'activeAt'>, now: number) => run.status === 'running' && now - run.activeAt >= QUIET_MS

export function lane(run: Pick<Run, 'status' | 'handling' | 'outcome' | 'commits' | 'pushed'>): Lane {
  if (run.status === 'running' || run.handling) return 'running'
  if (run.status === 'crashed' || run.outcome !== 'done') return 'you'
  return run.commits > 0 && !run.pushed ? 'ship' : 'done'
}
