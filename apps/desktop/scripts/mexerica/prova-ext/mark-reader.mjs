import { setTimeout as sleep } from 'node:timers/promises'

const entry = process.env.LAB_SRC + '/apps/desktop/electron/main/mexerica/skyberga/'
const { createDesktopSession } = await import(entry + 'desktop-session.ts')
const { chromeWindowProof } = await import(entry + 'chrome-window-proof.ts')
const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const source = {
  isDestroyed: () => false,
  webContents: {
    getURL: () => 'app://./index.html',
    send() {},
    mainFrame: { url: 'app://./index.html' },
  },
}
const session = createDesktopSession({
  closed: false,
  source,
  binding: { ...owner, teamId: 'team' },
  measured: true,
})
const { controller, driver, runtime, overlay } = session
runtime.ensureGuard()
overlay.restart()
for (let i = 0; i < 80 && !runtime.guard?.health().tapActive; i++) await sleep(120)
await controller.command(owner, { type: 'start', conversationId: 'chat' })
await sleep(500)
const initial = controller.grant()
if (!initial) throw Error('No fixture session')
if (initial.mode !== 'act')
  await controller.command(owner, {
    type: 'setMode',
    sessionId: initial.sessionId,
    generation: initial.generation,
    mode: 'act',
  })

export async function check(marker) {
  const signal = AbortSignal.timeout(2500)
  const grant = controller.grant()
  const surface = await driver.probe(signal)
  if (!grant || !surface || surface.bundleId !== 'com.google.Chrome') {
    return { hits: 0, areas: 0, banner: false, heading: false }
  }
  const snapshot = await driver.snapshot({ grant, target: surface }, signal)
  const inside = new Set()
  let areas = 0
  let hits = 0
  let banner = false
  let heading = false
  for (const node of snapshot?.nodes ?? []) {
    const area = node.role === 'AXWebArea'
    if (area) areas++
    if (!area && !inside.has(node.parent_index)) continue
    inside.add(node.index)
    const words = [node.label, node.description, node.title]
    if (words.includes(marker)) hits++
    if (words.includes('Mexerica is controlling this tab')) banner = true
    if (words.includes('Uma página de teste')) heading = true
  }
  return { hits, areas, banner, heading }
}

const identity = (surface) => ({
  pid: surface.appPid,
  started: surface.startTime,
  windowId: surface.windowId,
  stepTab: surface.stepTab,
})

export async function strict(phase) {
  const signal = AbortSignal.timeout(1900)
  const grant = controller.grant()
  const before = await driver.probe(signal)

  if (!grant || !before || before.bundleId !== 'com.google.Chrome' || !before.stepTab)
    return { accepted: false, reason: 'surface' }
  const stage = await phase()
  const proof = chromeWindowProof(identity(before), stage.page)

  if (!(await stage.mark(proof.marker))) return { accepted: false, reason: 'mark' }
  const snapshot = await driver.snapshot({ grant, target: before }, signal)
  const confirmed = (await stage.confirm(proof.marker))
    ? { ...stage.page, marker: proof.marker }
    : null
  const after = await driver.probe(signal)

  if (!snapshot || !after) return { accepted: false, reason: 'reading' }
  const accepted = Boolean(proof.certify(identity(after), snapshot, confirmed))

  return {
    accepted,
    confirmed: Boolean(confirmed),
    cut: snapshot.cut ?? false,
    frontmost: snapshot.frontmost,
    stableTab: before.stepTab === after.stepTab,
    areas: snapshot.nodes.filter(({ role }) => role === 'AXWebArea').length,
    hits: snapshot.nodes.filter(({ label, description, title }) =>
      [label, description, title].includes(proof.marker),
    ).length,
  }
}

export async function close() {
  await controller.shutdown()
  overlay.dispose()
  runtime.dispose()
}
