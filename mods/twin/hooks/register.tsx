import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Aside, Run, Snapshot } from '../types'
import { DASH_COPY, DASHBOARD_FILE, DASHBOARD_PANE, dashboardView, parseDashboard } from './dashboard.ts'
import { DesktopBand, DesktopBoard, DesktopDashboard } from './desktop.tsx'
import { COPY, band, board, isBusy, type Ctl, type Sent } from './model.ts'
import { TerminalBand, TerminalBoard, TerminalDashboard, frameBlits, frameRows, nextStep } from './terminal.tsx'

const PANE = 'twin'
const BUSY_POLL_MS = 8_000
const IDLE_POLL_MS = 30_000
const FLOW_MS = 120
const DRAW_LOOKS = 10
const DRAW_LOOK_MS = 100

const snapshot = atom({ plugin: 'twin', key: 'snapshot' } as const, null)
const dashboardAtom = atom({ plugin: 'twin', key: 'dashboard' } as const, null)
const expandedAtom = atom({ plugin: 'twin', key: 'expanded' } as const, [] as string[])
const asideAtom = atom({ plugin: 'twin', key: 'aside' } as const, {} as Aside)
const theirsAtom = atom({ plugin: 'twin', key: 'showTheirs' } as const, false)
const nudgeAtom = atom({ plugin: 'twin', key: 'nudge' } as const, 0)
const sentAtom = atom({ plugin: 'twin', key: 'sent' } as const, {} as Record<string, Sent>)

type Showing = 'shown' | 'hidden' | 'refused'

const draws = new Map<string, number>()
let surface: string | undefined

const drawsOf = (id: string) => draws.get(id) ?? 0
const sayShown = (showing: Showing, title: string) => ({ shown: `Opened the ${title}`, hidden: COPY.panelHidden, refused: COPY.openFailed })[showing]

let frame: { site: string; width: number; rows: number } | undefined
let flowStep = 0
let flowTimer: Timer | undefined

function stopFlow() {
  flowTimer?.cancel()
  flowTimer = undefined
}

async function flow($: EngineInterface) {
  if (!frame) return stopFlow()
  flowStep = nextStep(flowStep)
  const { site, width, rows } = frame
  for (const { key, cells } of frameBlits(width, rows, flowStep)) {
    const { deny } = await $.ui.blit({ requestId: site, key, cells })
    if (deny !== undefined) return stopFlow()
  }
}

async function refresh($: EngineInterface) {
  if (!root) return
  session = await $.session.id()
  const result = await $.process.run([bun, 'twin.ts', 'runs', '--json'], { cwd: root, timeoutMs: 20_000 }).catch(() => null)
  if (!result || result.exitCode !== 0) return
  const parsed = (() => {
    try {
      return JSON.parse(result.stdout) as Omit<Snapshot, 'readAt' | 'theirs' | 'name'>
    } catch {
      return null
    }
  })()
  if (!parsed) return
  const isMine = (run: Run) => !run.owner || run.owner === session || run.ownerSession?.state === 'closed'
  const next: Snapshot = {
    ...parsed,
    name,
    runs: parsed.runs.filter(isMine),
    theirs: parsed.runs.filter(run => !isMine(run)),
    readAt: await $.clock.now(),
  }
  await loadAside($, parsed.runs.map(run => run.id))
  await update($, snapshot, () => next)
}

const ASIDE = 'aside:'

async function loadAside($: EngineInterface, open: string[]) {
  const keys = (await $.store.keys().catch(() => [])).filter(key => key.startsWith(ASIDE))
  const kept: Aside = {}
  for (const key of keys) {
    const id = key.slice(ASIDE.length)
    const turn = open.includes(id) ? await $.store.get(key).catch(() => undefined) : undefined
    if (typeof turn === 'number') kept[id] = turn
    else if (!open.includes(id)) await $.store.delete(key).catch(() => undefined)
  }
  if (Object.keys(kept).length) await update($, asideAtom, all => ({ ...all, ...Object.fromEntries(Object.entries(kept).map(([id, turn]) => [id, Math.max(turn, all[id] ?? 0)])) }))
}

async function setAside($: EngineInterface, run: Run) {
  await update($, asideAtom, all => ({ ...all, [run.id]: run.turn }))
  $.ui.toast(COPY.asideDone)
  await $.store.set(ASIDE + run.id, run.turn).catch(() => undefined)
}

async function tellNews($: EngineInterface) {
  const runs = (await read($, snapshot))?.runs.filter(run => run.news && run.owner === session) ?? []
  if (!root || !runs.length) return
  const state = (await $.session.info().catch(() => null))?.state
  for (const { id, slug, turn, news } of runs) {
    if (!news || telling.has(news)) continue
    if (state?.status === 'waiting' && !shown.has(news)) {
      shown.add(news)
      $.ui.toast(`${COPY.answeredOnWeb}: ${slug}`)
    }
    if (state && state.status !== 'idle') continue
    telling.add(news)
    const cwd = root
    void $.prompt
      .submit({ text: news })
      .then(sent => sent.drop === undefined, () => false)
      .then(isIn => (isIn ? $.process.run([bun, 'twin.ts', 'told', id, String(turn)], { cwd, timeoutMs: 20_000 }) : telling.delete(news)))
      .catch(() => {})
  }
}

async function loadDashboard($: EngineInterface) {
  if (!root) return
  const text = await $.fs.read(`${root}/${DASHBOARD_FILE}`).catch(() => null)
  await update($, dashboardAtom, () => parseDashboard(text))
}

async function isDrawn($: EngineInterface, id: string, before: number): Promise<boolean> {
  for (let look = 0; look < DRAW_LOOKS && drawsOf(id) === before; look++) {
    await $.clock.sleep(DRAW_LOOK_MS)
    await update($, nudgeAtom, n => n + 1)
  }
  return drawsOf(id) !== before
}

async function showPane($: EngineInterface, id: string, title: string): Promise<Showing> {
  const before = drawsOf(id)
  try {
    for (const own of [PANE, DASHBOARD_PANE]) void $.ui.close({ id: own }).catch(() => undefined)
    const opened = await $.ui.open({ id, title })
    if (!opened.isPlaced) {
      $.ui.log(`${id}: ${opened.reason}`)
      return 'refused'
    }
    return surface !== 'desktop' || (await isDrawn($, id, before)) ? 'shown' : 'hidden'
  } catch (error) {
    $.ui.log(`${id}: ${error instanceof Error ? error.message : String(error)}`)
    return 'refused'
  }
}

async function pressOpen($: EngineInterface) {
  const showing = await showPane($, PANE, name)
  if (showing !== 'shown') $.ui.toast(sayShown(showing, name))
}

async function openWeb($: EngineInterface): Promise<string> {
  if (!root) return COPY.webFailed
  const result = await $.process.run([bun, 'twin.ts', 'web', '--open'], { cwd: root, timeoutMs: 20_000 }).catch(() => null)
  if (result?.exitCode === 0) return result.stdout.trim()
  return result?.stderr.trim().split('\n').at(-1) || COPY.webFailed
}

async function pressWeb($: EngineInterface) {
  $.ui.toast(COPY.webOpening)
  $.ui.toast(await openWeb($))
}

async function controls($: EngineInterface, surface: string, toggleReport?: (key: string) => void): Promise<Ctl> {
  const [expanded, showTheirs, sent] = await Promise.all([read($, expandedAtom), read($, theirsAtom), read($, sentAtom)])
  const toggle = (id: string) => void update($, expandedAtom, list => (list.includes(id) ? list.filter(i => i !== id) : [...list, id]))
  return {
    act: text => void $.prompt.submit({ text }),
    fill: text => void $.prompt.fill({ text }),
    sent,
    markSent: (run, label) => void $.clock.now().then(at => update($, sentAtom, all => ({ ...all, [run.id]: { label, at, turn: run.turn, status: run.status } }))),
    expanded,
    toggle: id => (toggleReport && id.startsWith('report:') ? toggleReport(id) : toggle(id)),
    setAside: run => void setAside($, run),
    showTheirs,
    setShowTheirs: next => void update($, theirsAtom, () => next),
    openWeb: surface === 'mobile' ? null : () => void pressWeb($),
    name,
  }
}

let root: string | null = null
let session: string | null = null
let name = 'twin'
const telling = new Set<string>()
const shown = new Set<string>()
let bun = 'bun'

const Profile = (text: string): { name?: unknown; bun?: unknown } => {
  try {
    const value: unknown = JSON.parse(text)
    return typeof value === 'object' && value !== null ? value : {}
  } catch {
    return {}
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const dir = await $.session.root()
    const isTwin = await $.fs.stat(`${dir}/twin.ts`).then(
      () => true,
      () => false,
    )
    if (!isTwin) return next(e)
    root = dir
    const profile = Profile(await $.fs.read(`${dir}/profile/twin.json`).catch(() => ''))
    if (typeof profile.name === 'string') name = profile.name
    if (typeof profile.bun === 'string') bun = profile.bun

    await $.command.register({
      name: 'twin',
      description: `Open a pane of every run ${name} has sent to other projects`,
    })
    await $.command.register({ name: 'twin-web', description: `Open ${name} in your browser: who works on what, projects, notes and profile` })
    await $.command.register({ name: 'twin-dashboard', description: `Open how much ${name} works for you` })
    await Promise.all([refresh($), loadDashboard($)])

    const poll = async () => {
      await refresh($)
      await tellNews($)
      $.clock.after(isBusy(await read($, snapshot)) ? BUSY_POLL_MS : IDLE_POLL_MS, poll)
    }
    $.clock.after(BUSY_POLL_MS, poll)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    await Promise.all([refresh($), loadDashboard($)])
    return next(e)
  })

  on('command.run', { command: 'twin' }, async $ => {
    const [showing] = await Promise.all([showPane($, PANE, name), refresh($)])
    return { text: sayShown(showing, `${name} pane`) }
  })

  on('command.run', { command: 'twin-web' }, async $ => ({ text: await openWeb($) }))

  on('command.run', { command: 'twin-dashboard' }, async $ => {
    const [showing] = await Promise.all([showPane($, DASHBOARD_PANE, `${name} dashboard`), loadDashboard($)])
    return { text: sayShown(showing, `${name} dashboard`) }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    surface = e.surface
    const now = await $.clock.now()
    const view = band(await read($, snapshot), now, await read($, asideAtom))
    if (!root || !view || e.props.hasSurvey) {
      frame = undefined
      stopFlow()
      return next(e)
    }
    const ui = $.ui.resolve(e)
    const openPane = () => void pressOpen($)
    const ctl = await controls($, e.surface, key => {
      openPane()
      void update($, expandedAtom, list => (list.includes(key) ? list : [...list, key]))
    })
    if (e.surface !== 'terminal') return <DesktopBand ui={ui} band={view} ctl={ctl} now={now} name={name} open={openPane} />
    const width = e.props.bodyColumns
    frame = { site: e.requestId, width, rows: frameRows(view) }
    flowTimer ??= $.clock.every(FLOW_MS, () => void flow($))
    return <TerminalBand ui={ui} band={view} ctl={ctl} now={now} name={name} width={width} step={flowStep} open={openPane} />
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    draws.set(PANE, drawsOf(PANE) + 1)
    await read($, nudgeAtom)
    const ui = $.ui.resolve(e)
    const now = await $.clock.now()
    const ctl = await controls($, e.surface)
    const view = board(await read($, snapshot), now, ctl.expanded, await read($, asideAtom))
    if (!view) {
      return (
        <ui.Box flexDirection="column" gap={1} alignItems="flex-start">
          <ui.Text dimColor>{COPY.empty}</ui.Text>
          {ctl.openWeb && <ui.Button key="web" label={COPY.web} onPress={ctl.openWeb} />}
        </ui.Box>
      )
    }
    return e.surface === 'terminal' ? <TerminalBoard ui={ui} board={view} now={now} ctl={ctl} /> : <DesktopBoard ui={ui} board={view} now={now} ctl={ctl} />
  })

  on('ui.render', { component: 'Pane', requestId: DASHBOARD_PANE }, async ($, e) => {
    draws.set(DASHBOARD_PANE, drawsOf(DASHBOARD_PANE) + 1)
    await read($, nudgeAtom)
    const ui = $.ui.resolve(e)
    const view = dashboardView(await read($, dashboardAtom), await $.clock.now())
    if (!view) return <ui.Text dimColor>{DASH_COPY.empty}</ui.Text>
    return e.surface === 'terminal' ? <TerminalDashboard ui={ui} view={view} width={e.props.bodyColumns} /> : <DesktopDashboard ui={ui} view={view} />
  })
}
