import type { Lane, Run } from '../types'

export const QUIET_MS = 10 * 60_000

export const isQuiet = (run: Pick<Run, 'status' | 'activeAt'>, now: number) => run.status === 'running' && now - run.activeAt >= QUIET_MS

const TRIALS = ['uat', 'sit', 'sit-2', 'staging']

export const isTrial = (branch: string) => TRIALS.includes(branch)

export const stepLabel = (branch: string) => (isTrial(branch) ? `Ship ${branch.toUpperCase()}` : `Land in ${branch}`)

export function lane(run: Pick<Run, 'status' | 'handling' | 'outcome' | 'landing'>): Lane {
  if (run.status === 'running' || run.handling) return 'running'
  if (run.status === 'crashed' || run.outcome !== 'done') return 'you'
  return run.landing.next && isTrial(run.landing.next) ? 'ship' : 'done'
}
