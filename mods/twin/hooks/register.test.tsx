import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const NOW = 1_800_000_000_000

const RUNS = {
  runs: [
    { id: 'a', project: 'booking-site', slug: 'tour-map', status: 'running', outcome: null, answered: false, gates: [], turn: 3, doing: 'merge popup branch', agents: [{ id: 's1', type: 'poteto-agent', description: 'Implement VAT breakdown', model: 'opus', isRunning: true, doing: 'writing the receipt test', activeAt: NOW - 60_000 }, { id: 's2', type: 'Explore', description: 'Map header surfaces', model: 'opus', isRunning: false, doing: 'done', activeAt: NOW - 300_000 }], commits: 5, landing: { in: null, next: null }, activeAt: NOW - 120_000 },
    { id: 'b', project: 'booking-site', slug: 'cms-error', status: 'finished', outcome: 'done', answered: false, gates: [], turn: 1, doing: 'fetchData throws', agents: [], commits: 1, landing: { in: 'develop', next: 'uat' }, activeAt: NOW - 600_000 },
    { id: 'c', project: 'ops', slug: 'deploy', status: 'finished', outcome: 'needs-approval', answered: false, gates: ['push'], turn: 1, doing: '', agents: [], commits: 1, landing: { in: null, next: null }, activeAt: NOW },
    { id: 'd', project: 'nok', slug: 'stuck', status: 'running', outcome: null, answered: false, gates: [], turn: 1, doing: 'waiting on CI', agents: [], commits: 0, landing: { in: null, next: null }, activeAt: NOW - 15 * 60_000 },
    { id: 'e', project: 'demo', slug: 'cli-quote', status: 'finished', outcome: null, answered: true, gates: [], turn: 1, doing: 'bun test passes 38', agents: [], commits: 1, landing: { in: null, next: null }, activeAt: NOW },
  ],
}

const SURFACES = ['terminal', 'desktop'] as const

const BAND_PROPS = { hasSurvey: false, isWorking: false, maxRows: 4, bodyColumns: 80, scroll: { offset: 0, bodyRows: 4 }, view: {} }

async function start($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], root: string, data: { runs: unknown[] } = RUNS, web = { exitCode: 0, stdout: 'Opened: http://127.0.0.1:4700\n', stderr: '' }, tick: Promise<void>[] = [], told: string[] = [], refusal?: { value: { isPlaced: false; reason: string } } | { deny: string }, closing?: Promise<void>) {
  on('session.root', () => ({ value: root }))
  on('session.id', () => ({ value: 'me' }))
  on('fs.stat', (_, e) => (e.path === '/dev/nok/twin.ts' ? { value: { kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false } } : { deny: 'missing' }))
  on('fs.read', (_, e) => (e.path === '/dev/nok/profile/twin.json' ? { value: JSON.stringify({ name: 'nok', bun: '/opt/bun' }) } : { deny: 'missing' }))
  on('process.run', (_, e) => {
    const isWeb = e.argv.includes('web')
    if (e.argv.includes('told')) told.push(e.argv.slice(2).join(' '))
    if (isWeb) expect(e.argv).toEqual(['/opt/bun', 'twin.ts', 'web', '--open'])
    return { value: { ...(isWeb ? web : { exitCode: 0, stdout: JSON.stringify(data), stderr: '' }), isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('clock.now', () => ({ value: NOW }))
  let polls = 0
  on('clock.after', async () => {
    const due = tick[polls++]
    if (!due) return { deny: 'no timers in tests' }
    await due
    return { value: undefined }
  })
  on('command.register', () => ({ value: { command: 'twin' } }))
  const seats = new Set<string>()
  const calls: string[] = []
  on('ui.close', async (_, e) => {
    if (closing) await closing
    if (seats.delete(e.id)) calls.push(`close ${e.id}`)
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    if (refusal) return refusal
    calls.push(seats.has(e.id) ? `retitle ${e.id}` : `open ${e.id}`)
    seats.add(e.id)
    return { value: { isPlaced: true } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: root, surface: 'desktop', isInteractive: true })
  return calls
}

const PANE_PROPS = { title: 'nok', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 30 }, view: {} } as const

test('on the terminal the band frames a row per decision in the rainbow, with the status line beneath', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await start($, on, '/dev/nok')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'terminal', props: BAND_PROPS })
  expect(await ui.find({ type: 'Text', text: /Approve push for deploy/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /in progress/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /waiting/ })).toBeDefined()
  expect(await ui.find({ type: 'Raster', key: 'twin-top' })).toBeDefined()
  expect(await ui.find({ type: 'Raster', key: 'twin-left-2' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^─+$/ })).toBeDefined()
  await ui.press({ key: 'bar-c-Approve push' })
  expect(sent).toEqual(['ok push c'])
  await ui.unmount()
})

test('on desktop each decision gets its own bar above the status line, and its approve button sends the prompt', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await start($, on, '/dev/nok')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'desktop', props: BAND_PROPS })
  expect(await ui.find({ type: 'Text', text: /Approve push for deploy/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /bun test passes 38/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /in progress/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\$/ })).toBeUndefined()
  await ui.press({ key: 'bar-c-Approve push' })
  expect(sent).toEqual(['ok push c'])
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`on ${surface} a blocked card says what it is stuck on and offers the buttons that clear it`, async ($, on) => {
    const sent: string[] = []
    on('prompt.submit', (_, e) => {
      sent.push(e.text)
      return { text: e.text }
    })
    const filled: string[] = []
    on('prompt.fill', (_, e) => {
      filled.push(e.text)
      return { isFilled: true }
    })
    const blocked = { id: 'f', project: 'shop', slug: 'qr-repay', status: 'finished', outcome: 'blocked', answered: false, gates: [], turn: 2, doing: 'paused until the backend fixes QR checkout', agents: [], commits: 0, landing: { in: null, next: null }, activeAt: NOW }
    await start($, on, '/dev/nok', { runs: [blocked] })
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await ui.find({ type: 'Text', text: /paused until the backend fixes QR checkout/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /qr-repay is blocked/ })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'bar-f-Report' })).toBeDefined()
    await ui.press({ key: 'bar-f-Answer' })
    expect(filled).toEqual(['Answer for f: '])
    expect(await ui.find({ type: 'Button', key: 'bar-f-Close job' })).toBeUndefined()
    await ui.unmount()
    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    await pane.press({ key: 'f-Close job' })
    expect(sent).toEqual(['Close f'])
    await pane.unmount()
  })
}

test('on the terminal the pane leads with decisions, shows live subagents, and opens a report in place', async ($, on) => {
  await start($, on, '/dev/nok')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'terminal', props: PANE_PROPS })
  expect(await ui.find({ type: 'Text', text: /3 waiting on you/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Approve push for deploy/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /merge popup branch/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Implement VAT breakdown/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /writing the receipt test/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /quiet for 15m/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /No report yet/ })).toBeUndefined()
  await ui.press({ key: 'c-Report' })
  expect(await ui.find({ type: 'Text', text: /No report yet/ })).toBeDefined()
  await ui.unmount()
})

test('on desktop the pane leads with the decisions and shows what each subagent of a running run is doing', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  await start($, on, '/dev/nok')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  expect(await ui.find({ type: 'Text', text: /3 waiting on you/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /merge popup branch/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Implement VAT breakdown/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /writing the receipt test/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /quiet for 15m/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\$/ })).toBeUndefined()
  await ui.press({ key: 'c-Approve push' })
  expect(sent).toEqual(['ok push c'])
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`on ${surface} the band carries the same status line and the same decisions`, async ($, on) => {
    await start($, on, '/dev/nok')
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await ui.find({ type: 'Text', text: /3 waiting on you/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /2 in progress/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /ops · just now/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Needs attention$/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'bar-e-Report' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'bar-e-Answer' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'bar-e-Close job' })).toBeUndefined()
    expect(await ui.find({ type: 'Button', key: 'bar-b-Ship UAT' })).toBeUndefined()
    await ui.unmount()
  })

  test(`on ${surface} the pane shows the same sections in the same order`, async ($, on) => {
    await start($, on, '/dev/nok')
    const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    expect(await ui.find({ type: 'Text', text: /^3 waiting on you$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^2 in progress · 1 agent working$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^In progress$/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'b-Ship UAT' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'e-Answer' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'e-Close job' })).toBeDefined()
    await ui.unmount()
  })

  test(`pressing the band opens the pane on ${surface}`, async ($, on) => {
    const calls = await start($, on, '/dev/nok')
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    await ui.press({ key: 'open' })
    expect(calls).toEqual(['open twin'])
    await ui.unmount()
  })
}

for (const surface of SURFACES) {
  test(`on ${surface} Not now takes a finished job off the band without closing it, and it comes back when the job has something new`, async ($, on) => {
    const sent: string[] = []
    on('prompt.submit', (_, e) => {
      sent.push(e.text)
      return { text: e.text }
    })
    const stored = new Map<string, unknown>([['aside:elsewhere', '1 uat']])
    on('store.get', (_, e) => ({ value: stored.get(e.key) }))
    on('store.set', (_, e) => (stored.set(e.key, e.value), { value: undefined }))
    const ready = { ...RUNS.runs[1]! }
    const data = { runs: [ready] }
    await start($, on, '/dev/nok', data)
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await ui.find({ type: 'Button', key: 'bar-b-Ship UAT' })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'bar-b-Close job' })).toBeUndefined()
    await ui.press({ key: 'bar-b-Not now' })
    expect(await ui.find({ type: 'Button', key: 'bar-b-Ship UAT' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /1 set aside/ })).toBeDefined()
    expect(sent).toEqual([])
    expect(Object.fromEntries(stored)).toEqual({ 'aside:elsewhere': '1 uat', 'aside:b': '1 uat' })
    await ui.unmount()

    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    expect(await pane.find({ type: 'Text', text: /Nothing waiting on you/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^Set aside$/ })).toBeDefined()
    expect(await pane.find({ type: 'Button', key: 'b-Not now' })).toBeUndefined()
    await pane.press({ key: 'b-Put back' })
    expect(await pane.find({ type: 'Text', text: /1 waiting on you/ })).toBeDefined()
    await pane.press({ key: 'b-Not now' })
    await pane.press({ key: 'b-Close job' })
    expect(sent).toEqual(['Close b'])
    await pane.unmount()

    const restart = () => $.session.start({ cwd: '/dev/nok', surface: 'desktop', isInteractive: true })
    await restart()
    const still = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await still.find({ type: 'Text', text: /1 set aside/ })).toBeDefined()
    await still.unmount()
    ready.landing = { in: 'uat', next: 'sit' }
    await restart()
    const landed = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await landed.find({ type: 'Button', key: 'bar-b-Ship SIT' })).toBeDefined()
    await landed.unmount()
    ready.landing = { in: 'develop', next: 'uat' }
    ready.turn = 2
    await restart()
    const again = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await again.find({ type: 'Button', key: 'bar-b-Ship UAT' })).toBeDefined()
    await again.unmount()
  })
}

for (const surface of SURFACES) {
  test(`on ${surface} Not now clears every kind of card off the band and sends nothing`, async ($, on) => {
    const sent: string[] = []
    on('prompt.submit', (_, e) => {
      sent.push(e.text)
      return { text: e.text }
    })
    const card = (id: string, over: object) => ({ ...RUNS.runs[1]!, id, slug: id, ...over })
    const runs = [card('approve', { outcome: 'needs-approval', gates: ['push'] }), card('ask', { outcome: 'needs-input' }), card('stuck', { outcome: 'blocked' }), card('dead', { status: 'crashed', outcome: null }), card('ship', {})]
    await start($, on, '/dev/nok', { runs })
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    for (const { id } of runs) await ui.press({ key: `bar-${id}-Not now` })
    expect(await ui.find({ type: 'Text', text: /waiting on you/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /5 set aside/ })).toBeDefined()
    expect(sent).toEqual([])
    await ui.unmount()
    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    await pane.press({ key: 'ask-Put back' })
    expect(await pane.find({ type: 'Text', text: /1 waiting on you/ })).toBeDefined()
    await pane.unmount()
  })
}

for (const surface of SURFACES) {
  test(`on ${surface} a finished job gets a card only once it can ship, and the pane says which jobs are not in develop yet`, async ($, on) => {
    const sent: string[] = []
    on('prompt.submit', (_, e) => {
      sent.push(e.text)
      return { text: e.text }
    })
    const at = (id: string, landing: object, over: object = {}) => ({ ...RUNS.runs[1]!, id, landing, ...over })
    const theirs = at('other', { in: null, next: 'develop' }, { owner: 'someone', ownerSession: { state: 'live', name: 'x', where: 'desktop', status: 'idle' } })
    await start($, on, '/dev/nok', { runs: [at('new', { in: null, next: 'develop' }), at('trunkless', { in: null, next: 'main' }), at('landed', { in: 'develop', next: 'uat' }), at('over', { in: 'uat', next: null }), theirs] })
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await ui.find({ type: 'Text', text: /1 waiting on you/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /waiting in other sessions/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /not in (develop|main) yet/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /cms-error is in develop, not in uat yet/ })).toBeDefined()
    await ui.press({ key: 'bar-landed-Ship UAT' })
    expect(sent).toEqual(['ship uat landed'])
    await ui.unmount()

    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    await pane.press({ key: 'theirs' })
    expect(await pane.find({ type: 'Text', text: /not in develop yet/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /not in main yet/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /fetchData throws/ })).toBeDefined()
    await pane.unmount()
  })
}

test('with nothing waiting on the user the frame is a rainbow of rasters on the terminal, status dots on desktop', async ($, on) => {
  const calm = { runs: RUNS.runs.filter(r => r.status === 'running') }
  await start($, on, '/dev/nok', calm)
  const terminal = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'terminal', props: BAND_PROPS })
  expect(await terminal.find({ type: 'Raster', key: 'twin-top' })).toBeDefined()
  expect(await terminal.find({ type: 'Text', text: /in progress/ })).toBeDefined()
  await terminal.unmount()
  const desktop = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'desktop', props: BAND_PROPS })
  expect(await desktop.find({ type: 'Raster' })).toBeUndefined()
  expect(await desktop.find({ type: 'Svg' })).toBeDefined()
  await desktop.unmount()
})

test('outside a twin repo the mod draws nothing', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  await start($, on, '/dev/other')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'terminal', props: BAND_PROPS })
  expect((await ui.find({ type: 'Text', text: /engine/ }))?.text).toBe('engine')
  await ui.unmount()
})

test("another session's runs leave the band and show as a count", async ($, on) => {
  const theirs = { ...RUNS.runs[2], id: 'x', slug: 'their-deploy', owner: 'other' }
  await start($, on, '/dev/nok', { runs: [{ ...RUNS.runs[0], owner: 'me' }, theirs] })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await ui.find({ type: 'Text', text: /working|in progress/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /their-deploy/ })).toBeUndefined()
    expect((await ui.find({ type: 'Text', text: /other sessions/ }))?.text).toMatch(/1 (waiting )?in other sessions/)
    await ui.unmount()
  }
})

test('a question the twin took on itself leaves the band and shows as in progress with what it is doing', async ($, on) => {
  const handled = { ...RUNS.runs[2], id: 'h', slug: 'receipt-api', outcome: 'needs-input', gates: [], owner: 'me', handling: 'checking the sit pipeline', doing: 'checking the sit pipeline' }
  await start($, on, '/dev/nok', { runs: [handled] })
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect(await band.find({ type: 'Text', text: /Answer/ })).toBeUndefined()
    expect(await band.find({ type: 'Text', text: /waiting on you/ })).toBeUndefined()
    expect(await band.find({ type: 'Text', text: /1 in progress/ })).toBeDefined()
    await band.unmount()
    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    expect(await pane.find({ type: 'Text', text: /checking the sit pipeline/ })).toBeDefined()
    await pane.unmount()
  }
})

test("the pane lists another session's runs apart from this session's", async ($, on) => {
  const theirs = { ...RUNS.runs[2], id: 'x', slug: 'their-deploy', owner: 'other' }
  await start($, on, '/dev/nok', { runs: [theirs] })
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    expect(await ui.find({ type: 'Text', text: /Nothing open/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /other sessions/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /their-deploy/ })).toBeDefined()
    await ui.unmount()
  }
})

test('on desktop Report opens the run report inside its card, without a prompt', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const withReport = { ...RUNS.runs[2], report: { did: 'Rebuilt SIT', pending: 'Push to develop', discovered: '-', verified: 'smoke 12/12', question: null, clicked: [], ideas: [], commits: ['a1c9e2f Merge fix'] } }
  await start($, on, '/dev/nok', { runs: [withReport] })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  expect(await ui.find({ type: 'Text', text: /smoke 12\/12/ })).toBeUndefined()
  await ui.press({ key: 'c-Report' })
  expect(await ui.find({ type: 'Text', text: /smoke 12\/12/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /a1c9e2f Merge fix/ })).toBeDefined()
  expect(sent).toEqual([])
  await ui.unmount()
})

test('on desktop a decision waiting in another session names that session and can be approved here', async ($, on) => {
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const elsewhere = { ...RUNS.runs[2], id: 'x', slug: 'their-deploy', owner: 'other', ownerSession: { state: 'live', name: 'release talk', where: 'desktop', status: 'idle' } }
  await start($, on, '/dev/nok', { runs: [elsewhere] })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  expect(await ui.find({ type: 'Text', text: /Waiting in other sessions/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /release talk.*Claude Desktop/ })).toBeDefined()
  await ui.press({ key: 'x-Approve push here' })
  expect(sent).toEqual(['Take x into this session and approve push'])
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`on ${surface} a pressed action turns into a sent note so it cannot be sent twice`, async ($, on) => {
    on('prompt.submit', (_, e) => ({ text: e.text }))
    await start($, on, '/dev/nok')
    const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    await ui.press({ key: 'c-Approve push' })
    expect(await ui.find({ type: 'Text', text: /Sent: Approve push/ })).toBeDefined()
    await ui.unmount()
  })
}

test('Answer puts a reply line in the prompt box instead of starting a turn', async ($, on) => {
  const filled: string[] = []
  const sent: string[] = []
  on('prompt.fill', (_, e) => {
    filled.push(e.text)
    return { isFilled: true }
  })
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return { text: e.text }
  })
  const question = { ...RUNS.runs[2], id: 'q', slug: 'faq', outcome: 'needs-input', gates: [], doing: 'Which copy?' }
  await start($, on, '/dev/nok', { runs: [question] })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  await ui.press({ key: 'q-Answer' })
  expect(filled).toEqual(['Answer for q: '])
  expect(sent).toEqual([])
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`on ${surface} the band names the agent from the profile`, async ($, on) => {
    await start($, on, '/dev/nok')
    const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    expect((await ui.find({ type: 'Text', text: /^nok$/ }))?.text).toBe('nok')
    await ui.unmount()
  })
}

test('a run whose session has closed comes back to this session with its buttons', async ($, on) => {
  const orphan = { ...RUNS.runs[2], owner: 'gone', ownerSession: { state: 'closed' } }
  await start($, on, '/dev/nok', { runs: [orphan] })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'desktop', props: BAND_PROPS })
  expect(await ui.find({ type: 'Text', text: /Approve push for deploy/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /other sessions/ })).toBeUndefined()
  await ui.unmount()
})

test('a refresh that fails leaves the mod quiet instead of breaking the session', async ($, on) => {
  on('session.root', () => ({ value: '/dev/nok' }))
  on('session.id', () => ({ value: 'me' }))
  on('fs.stat', (_, e) => (e.path === '/dev/nok/twin.ts' ? { value: { kind: 'file' as const, size: 1, mtimeMs: 0, isLink: false } } : { deny: 'missing' }))
  on('fs.read', () => ({ deny: 'missing' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'not json', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('clock.now', () => ({ value: NOW }))
  on('clock.after', () => ({ deny: 'no timers in tests' }))
  on('command.register', () => ({ value: { command: 'twin' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/dev/nok', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  expect(await ui.find({ type: 'Text', text: /Nothing open/ })).toBeDefined()
  await ui.unmount()
})

for (const surface of SURFACES) {
  test(`Web on the ${surface} band and pane opens the page in the browser and says where`, async ($, on) => {
    const toasts: string[] = []
    on('ui.toast', (_, e) => {
      toasts.push(e.text)
      return { value: undefined }
    })
    await start($, on, '/dev/nok')
    const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    await band.press({ key: 'web' })
    const pane = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface, props: PANE_PROPS })
    await pane.press({ key: 'web' })
    const pressed = ['Opening the web page', 'Opened: http://127.0.0.1:4700']
    expect(toasts).toEqual([...pressed, ...pressed])
    await band.unmount()
    await pane.unmount()
  })
}

for (const surface of SURFACES) {
  test(`Open on the ${surface} band brings back a pane that is open but out of sight`, async ($, on) => {
    const calls = await start($, on, '/dev/nok')
    const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface, props: BAND_PROPS })
    await band.press({ key: 'open' })
    expect(calls).toEqual(['open twin'])
    await band.press({ key: 'open' })
    expect(calls).toEqual(['open twin', 'close twin', 'open twin'])
    await band.unmount()
  })
}

test('Open says the side panel is hidden when the app never draws the pane, and stays quiet when it does', async ($, on) => {
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  let look = async () => {}
  on('clock.sleep', async () => {
    await look()
    return { value: undefined }
  })
  await start($, on, '/dev/nok')
  const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'desktop', props: BAND_PROPS })
  await band.press({ key: 'open' })
  const hidden = 'The side panel is hidden. Show it with the panel button at the top right'
  expect(toasts).toEqual([hidden])
  const typed = { command: 'twin', args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 80 } }
  expect(await $.command.run(typed)).toMatchObject({ text: hidden })
  look = async () => {
    look = async () => {}
    await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  }
  expect(await $.command.run(typed)).toMatchObject({ text: 'Opened the nok pane' })
  expect(toasts).toEqual([hidden])
  await band.unmount()
})

test('Open closes the dashboard of the same twin, which would keep a hidden side panel hidden', async ($, on) => {
  on('clock.sleep', () => ({ value: undefined }))
  const calls = await start($, on, '/dev/nok')
  const typed = { args: '', origin: { kind: 'composer' as const }, presentation: { isFullscreen: true, columns: 80 } }
  await $.command.run({ ...typed, command: 'twin-dashboard' })
  await $.command.run({ ...typed, command: 'twin' })
  expect(calls).toEqual(['open twin-dashboard', 'close twin-dashboard', 'open twin'])
})

test('Open asks for the pane within the press itself, so a narrow terminal still places it', async ($, on) => {
  const closing = Promise.withResolvers<void>()
  const calls = await start($, on, '/dev/nok', RUNS, undefined, undefined, undefined, undefined, closing.promise)
  const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'terminal', props: BAND_PROPS })
  await band.press({ key: 'open' })
  expect(calls).toEqual(['open twin'])
  closing.resolve()
  await band.unmount()
})

for (const [why, refusal] of [
  ['has nowhere to go', { value: { isPlaced: false as const, reason: 'no surface' } }],
  ['is refused', { deny: 'another plugin holds it' }],
] as const) {
  test(`a pane that ${why} says so instead of staying quiet`, async ($, on) => {
    const toasts: string[] = []
    on('ui.toast', (_, e) => {
      toasts.push(e.text)
      return { value: undefined }
    })
    on('ui.log', () => ({ value: undefined }))
    await start($, on, '/dev/nok', RUNS, undefined, undefined, undefined, refusal)
    const band = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'desktop', props: BAND_PROPS })
    await band.press({ key: 'open' })
    expect(toasts).toEqual(['The pane could not open here'])
    const said = await $.command.run({ command: 'twin', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
    expect(said).toMatchObject({ text: 'The pane could not open here' })
    await band.unmount()
  })
}

test('a page that cannot open says why instead of staying quiet', async ($, on) => {
  await start($, on, '/dev/nok', RUNS, { exitCode: 1, stdout: '', stderr: 'port 4700 is taken\n' })
  const answer = await $.command.run({ command: 'twin-web', args: '', origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } })
  expect(answer).toMatchObject({ text: 'port 4700 is taken' })
})

test('a phone gets no Web button, because the page opens on the computer', async ($, on) => {
  await start($, on, '/dev/nok')
  const ui = await $.ui.mount({ plugin: 'twin', component: 'AbovePrompt', surface: 'mobile', props: BAND_PROPS })
  expect(await ui.find({ type: 'Button', key: 'open' })).toBeDefined()
  expect(await ui.find({ type: 'Button', key: 'web' })).toBeUndefined()
  await ui.unmount()
})

test('with no runs the pane still leads to the page', async ($, on) => {
  await start($, on, '/dev/nok', { runs: [] })
  const ui = await $.ui.mount({ plugin: 'twin', component: 'Pane', requestId: 'twin', surface: 'desktop', props: PANE_PROPS })
  expect(await ui.find({ type: 'Button', key: 'web' })).toBeDefined()
  await ui.unmount()
})

const answered = (over: object) => ({ id: 'w', owner: 'me', project: 'ops', slug: 'clip', status: 'running', outcome: null, answered: false, gates: [], turn: 2, doing: '', news: 'The owner answered run w: "yes"', agents: [], commits: 0, landing: { in: null, next: null }, activeAt: NOW, ...over })

async function polled($: Parameters<TestBody>[0], on: Parameters<TestBody>[1], runs: object[], { drops = 0, states = [] as ('busy' | 'waiting' | 'idle')[] } = {}) {
  const toasts: string[] = []
  let looks = 0
  on('session.info', () => ({ value: { transcriptPath: '', state: { status: states[looks++] ?? 'idle' } } }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  const sent: string[] = []
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)
    return sent.length <= drops ? { drop: 'stopped' } : { text: e.text }
  })
  const gates = [0, 1].map(() => Promise.withResolvers<void>())
  await start($, on, '/dev/nok', { runs }, undefined, gates.map(g => g.promise), told)
  const atStart = [...sent]
  for (const gate of gates) {
    gate.resolve()
    for (let i = 0; i < 5_000; i++) await Promise.resolve()
  }
  return { atStart, sent, told, toasts }
}

test('an answer given on the web page is told once to the chat that sent the run, then marked as told', async ($, on) => {
  const { atStart, sent, told } = await polled($, on, [answered({})])
  expect(atStart).toEqual([])
  expect(sent).toEqual(['The owner answered run w: "yes"'])
  expect(told).toEqual(['told w 2'])
})

test("a chat hears nothing about a run that is not its own, or one nobody answered on the web page", async ($, on) => {
  const { sent, told } = await polled($, on, [answered({ id: 'x', owner: 'other' }), answered({ id: 'y', owner: 'gone', ownerSession: { state: 'closed' } }), answered({ id: 'n', owner: null }), answered({ id: 'z', news: null })])
  expect(sent).toEqual([])
  expect(told).toEqual([])
})

test('news the chat did not take is told again at the next look', async ($, on) => {
  const { sent, told } = await polled($, on, [answered({})], { drops: 1 })
  expect(sent.length).toBe(2)
  expect(told).toEqual(['told w 2'])
})

for (const status of ['busy', 'waiting'] as const) {
  test(`a ${status} chat is told only once it is idle`, async ($, on) => {
    const { sent, told, toasts } = await polled($, on, [answered({})], { states: [status, 'idle'] })
    expect(sent.length).toBe(1)
    expect(told).toEqual(['told w 2'])
    expect(toasts).toEqual(status === 'waiting' ? ['You answered this on the web page: clip'] : [])
  })

  test(`a chat that stays ${status} is not marked as told`, async ($, on) => {
    const { sent, told, toasts } = await polled($, on, [answered({})], { states: [status, status] })
    expect(sent).toEqual([])
    expect(told).toEqual([])
    expect(toasts.length).toBe(status === 'waiting' ? 1 : 0)
  })
}
