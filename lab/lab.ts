import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
const D = '../apps/desktop/electron/main/'
const { createDesktopSession } = await import(D + 'mexerica/skyberga/desktop-session.ts')
const { liveDirectFor } = await import(D + 'mexerica/skyberga/live-actions.ts')
const { createLiveToolBridge, actionOutcome } = await import(D + 'skyberga/live/live-tool-bridge.ts')
const { createLivePoint } = await import(D + 'skyberga/live/live-point.ts')
const { windowSelector } = await import(D + 'mexerica/skyberga/driver-window.ts')
const { toolSchema, toolInstructions, liveInstructions } = await import(D + 'skyberga/live/live-tools-schema.ts')
const { v14Fixtures } = await import('../packages/skyberga/src/fixtures.ts')
const own = await import('../apps/desktop/electron/mexerica/own-desktop.ts'); const { existsSync } = await import('node:fs')
if (existsSync(process.env.HOME + '/LAB_OWN')) own.registerOwnOrigins(() => ['http://127.0.0.1:8765'])
;(await import('../apps/desktop/electron/mexerica/cua-policy.ts')).registerBrowserAccess(() => true)
const out = (v: unknown) => process.stdout.write(JSON.stringify(v) + '\n')
const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const win = { isDestroyed: () => false, webContents: { getURL: () => 'app://./index.html', send() {}, mainFrame: { url: 'app://./index.html' } } }
const state: any = { closed: false, source: win, binding: { ...owner, teamId: 'team' }, measured: true }
const core: any = createDesktopSession(state)
if (!core) { out({ fatal: 'no session' }); process.exit(3) }
const { controller, runtime, overlay } = core
const seen: any[] = []
controller.subscribe((s: any, e: any, p: any) => { overlay.render(s, e, p); seen.push([Math.round(performance.now()), s.state, s.error ?? s.pauseReason ?? null]) })
runtime.ensureGuard()
overlay.restart()
await new Promise((r) => setTimeout(r, 500))
const ok = await controller.command(owner, { type: 'start', conversationId: 'chat' })
out({ start: ok })
const allowed = (g: any) => { const a = runtime.checkSight(g); return a.kind === 'allowed' ? a.surface : null }
const pointer = createLivePoint({ ink: core.ink, sessions: controller })
const lines: any[] = []
const tool = createLiveToolBridge({
  direct: liveDirectFor(core),
  context(grant: any) {
    const current = controller.grant(); const access = allowed(grant); const metadata = access && core.driver.metadata(access)
    if (!metadata || !current) return null
    return { grant: current, allowAct: core.values().allowAct, appsOff: false, target: windowSelector(metadata, 'live-selector') }
  },
  async submit(intent: any, turn: string) {
    if (intent.action === 'show') pointer.forget()
    try { const r = await runtime.submit(intent, turn); lines.push(r); return actionOutcome(r) } finally { runtime.finishTurn(intent.grant, turn) }
  },
  step: () => {}, point: pointer.draw, sketch: pointer.sketch,
} as any)
const stream = new AbortController()
out({ ready: true, values: { enabled: core.values().enabled, allowAct: core.values().allowAct }, tools: toolSchema, instructions: liveInstructions + ' ' + toolInstructions })
for await (const line of createInterface({ input: process.stdin })) {
  const m = JSON.parse(line); const t = performance.now()
  try {
    const grant = controller.grant()
    if (m.op === 'quit') break
    if (m.op === 'state') out({ id: m.id, snapshot: controller.snapshot(owner), health: runtime.guard?.health(), seen: seen.splice(0), surface: core.driver.surface() })
    else if (m.op === 'cmd') out({ id: m.id, reply: await controller.command(owner, { ...m.command, sessionId: grant?.sessionId, generation: grant?.generation }) })
    else if (m.op === 'ax') {
      const target = grant && allowed(grant); const t1 = performance.now()
      const snap = target && (await core.driver.snapshot({ grant, target }, stream.signal))
      const raw = core.driver.surface()
      out({ id: m.id, target, raw, nodes: snap?.nodes.length ?? null, full: m.full ? snap : undefined, sample: m.full ? 0 : snap?.nodes.filter((n: any) => /Text|Button|Web|Link/.test(n.role)).slice(0, 40).map((n: any) => [n.role, n.label, n.title, n.description, n.enabled, n.frame && Math.round(n.frame.x) + ',' + Math.round(n.frame.y), n.element_token ? 1 : 0]), readMs: Math.round(performance.now() - t1), ms: Math.round(performance.now() - t) })
    }
    else if (m.op === 'see') {
      const target = grant && allowed(grant); const meta = target && core.driver.metadata(target)
      const png = meta && (await core.capture(target, meta.windowFrame, stream.signal, () => true))
      if (!png) { out({ id: m.id, see: null, sight: grant && runtime.checkSight(grant).kind, ms: performance.now() - t }); continue }
      const dir = mkdtempSync(join(tmpdir(), 'lab-')); writeFileSync(dir + '/a.png', png)
      execFileSync('/usr/bin/sips', ['-s', 'format', 'jpeg', '-Z', '960', dir + '/a.png', '--out', dir + '/a.jpg'], { stdio: 'ignore' })
      out({ id: m.id, app: meta.appName, title: meta.windowTitle, see: readFileSync(dir + '/a.jpg').toString('base64'), ms: performance.now() - t }); rmSync(dir, { recursive: true })
    } else if (m.op === 'tool') {
      const snapshot = { ...v14Fixtures.snapshots.listening, sessionId: grant.sessionId, generation: grant.generation }
      lines.length = 0
      const outcome = await tool(snapshot as any, grant, { id: randomUUID(), tool: m.tool, input: m.input } as any, stream.signal)
      out({ id: m.id, outcome, detail: lines.map((r) => ({ status: r.status, error: r.error, via: r.via, sum: r.observedSummary })), ms: Math.round(performance.now() - t) })
    }
  } catch (e) { out({ id: m.id, threw: String((e as Error).stack).slice(0, 500) }) }
}
await controller.shutdown(); runtime.dispose(); overlay.dispose(); process.exit(0)
