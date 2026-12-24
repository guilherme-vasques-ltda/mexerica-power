// Throwaway proof (MEP-1923): one request, typed and then said, through a real site in Safari, a real
// chat window and a real note, with the app's own session, guard, driver, executor, steps and Live.
// The Bot's model, the Live provider and the microphone are simulated. No paid service is called.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import cp from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
const D = '../apps/desktop/electron/main/'
const { createDesktopSession } = await import(D + 'mexerica/skyberga/desktop-session.ts')
const { liveDirectFor } = await import(D + 'mexerica/skyberga/live-actions.ts')
const { createStepHands } = await import(D + 'mexerica/skyberga/step-hands.ts')
const { createStepWork } = await import(D + 'mexerica/skyberga/step-work.ts')
const { desktopRequest } = await import(D + 'mexerica/skyberga/session-link.ts')
const { handleSkybergaSteps } = await import('../apps/backend/src/mexerica/skyberga/steps-tool.ts')
const { sightOf } = await import(D + 'mexerica/skyberga/window-view.ts')
const { createLiveToolBridge } = await import(D + 'skyberga/live/live-tool-bridge.ts')
const { createLiveController } = await import(D + 'skyberga/live/live-controller.ts')
const { createLiveHandoff } = await import(D + 'skyberga/live/live-handoff.ts')
const { followSession } = await import(D + 'skyberga/live/live-session.ts')
;(await import('../apps/desktop/electron/mexerica/cua-policy.ts')).registerBrowserAccess(() => true)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (ready: () => unknown, ms = 20000) => {
  const end = performance.now() + ms
  while (!ready()) {
    if (performance.now() > end) return false
    await wait(10)
  }
  return true
}
let bad = 0
const check = (ok: unknown, what: string) => {
  if (!ok) bad++
  console.log(ok ? 'ok  ' : 'FAIL', what)
  return !!ok
}
const file = (path: string) => (existsSync(path) ? readFileSync(path, 'utf8') : '')
const openChat = (name: string) => execFileSync(process.env.LAB_ROOT + '/abrir', [name])

const forms: string[] = []
let number = ''
const page = `<!doctype html><title>Test site</title><h1>Test site</h1><form id=f>
<label>Name <input id=n aria-label=Name></label><p><label>Email <input id=e aria-label=Email></label><p>
<button type=submit>Send form</button></form><div id=r></div>
<script>f.onsubmit=async(ev)=>{ev.preventDefault();const t=await(await fetch('/send',{method:'POST',body:n.value+'|'+e.value})).text();
r.innerHTML='<p>Protocol</p><p>'+t+'</p>'}</script>`
// The bar of the Desktop, drawn by its own code in a window of the proof. What it is told and what
// its buttons ask for go through here, as they would through the app.
const mime: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.woff2': 'font/woff2' }
const bar = { layout: [] as any[], painted: 0, covered: 0, presses: 0, session: null as any, frame: null as { x: number; y: number } | null, proc: undefined as ReturnType<typeof spawn> | undefined, pages: new Set<(name: string, data: unknown) => void>() }
function barStream(s: any) {
  s.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
  const send = (name: string, data: unknown) => s.write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n')
  bar.pages.add(send)
  if (bar.session) send('session', bar.session)
  const off = hold.subscribe((value: any) => {
    if (!value && bar.painted) { console.log('   visible ms', Math.round(performance.now() - bar.painted)); bar.painted = 0 }
    send('hold', value)
  })
  send('hold', hold.current())
  s.on('close', () => { off(); bar.pages.delete(send) })
}
function barAsked(name: string, body: any) {
  if (name === 'layout') { bar.layout = body.buttons; return }
  if (name === 'shown') {
    if (!bar.painted && hold.current()) { bar.painted = performance.now(); console.log('   bar drew the notice') }
    hold.shown(body.endsAt)
    return
  }
  console.log('   bar asked', name, body.message ?? '')
  if (name === 'cancel') hold.cancel()
  if (name === 'pause') work.pause()
  if (name === 'resume') void work.resume()
}
createServer((q, s) => {
  const path = new URL(q.url ?? '/', 'http://lab').pathname
  if (path === '/bar/stream') return barStream(s)
  if (path.startsWith('/bar/')) {
    let body = ''
    q.on('data', (d) => (body += d)).on('end', () => { barAsked(path.slice(5), body ? JSON.parse(body) : {}); s.end('{}') })
    return
  }
  const asset = path.startsWith('/barra/') ? process.env.LAB_BAR_DIST + path.slice(6) : path.startsWith('/mexerica/mexeriquinhas/') ? process.env.LAB_BAR_ART + path.slice(23) : null
  if (asset) {
    if (asset.includes('..') || !existsSync(asset)) { s.writeHead(404).end(); return }
    s.writeHead(200, { 'content-type': mime[extname(asset)] ?? 'application/octet-stream' }).end(readFileSync(asset))
    return
  }
  if (q.method === 'POST') {
    let body = ''
    q.on('data', (d) => (body += d)).on('end', () => {
      forms.push(body)
      number = '4821349' + String(Math.floor(Math.random() * 90000) + 10000)
      s.end(number)
    })
  } else s.setHeader('content-type', 'text/html; charset=utf-8').end(page)
}).listen(8765, '127.0.0.1')

const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const win = { isDestroyed: () => false, webContents: { getURL: () => 'app://./index.html', send() {}, mainFrame: { url: 'app://./index.html' } } }
const core: any = createDesktopSession({ closed: false, source: win, binding: { ...owner, teamId: 'team' }, measured: true } as any)
const { controller, runtime, overlay, driver, work, hold } = core
const DIAG = !!process.env.LAB_DIAG
const t0 = performance.now()
const epoch0 = Date.now()
const at = () => String(Math.round(performance.now() - t0)).padStart(7)
let execSeen = 0
const execLog = () => {
  const lines = file('/tmp/exec.log').split('\n').filter(Boolean)
  for (const line of lines.slice(execSeen)) console.log(String(Number(line.split(' ')[0]) - epoch0).padStart(7), '    executor', line.split(' ').slice(1).join(' '))
  execSeen = lines.length
}
const tuple = (n: any) => [n.role, n.label ?? '', n.title ?? '', n.description ?? ''].join('|').slice(0, 90)
const inPage = (nodes: any[]) => {
  const area = new Set<number>()
  return nodes.map((n) => {
    if (n.role !== 'AXWebArea' && (n.parent_index === null || !area.has(n.parent_index))) return false
    area.add(n.index)
    return true
  })
}
const diffNodes = (a: any, b: any) => {
  const count = new Map<string, number>()
  for (const [state, sign] of [[a, -1], [b, 1]] as const) {
    const page = inPage(state.nodes)
    state.nodes.forEach((n: any, i: number) => { const k = (page[i] ? 'P ' : '  ') + tuple(n); count.set(k, (count.get(k) ?? 0) + sign) })
  }
  return [...count].filter(([, v]) => v).map(([k, v]) => (v > 0 ? '+' : '-') + (Math.abs(v) > 1 ? Math.abs(v) + 'x' : '') + ' ' + k)
}
// When the gate stops letting the window in front be read, what is on the screen says why.
const gateSaid = { kind: 'allowed', at: 0 }
const sync1 = cp.execFileSync
function checkCapture(grant: any) {
  const r = runtime.checkCapture(grant)
  if (r.kind === gateSaid.kind) return r
  console.log('   gate', r.kind, gateSaid.kind === 'allowed' ? '' : 'after ms ' + Math.round(performance.now() - gateSaid.at))
  if (gateSaid.kind === 'allowed') {
    gateSaid.at = performance.now()
    const from = performance.now()
    execFile(process.env.LAB_ROOT + '/skyberga-guard', ['--surface'], { timeout: 3000 }, (e, out) => console.log('      asked again: surface', e ? 'refused ' + String((e as any).code ?? e.message).slice(0, 30) : JSON.stringify(JSON.parse(out).appName), Math.round(performance.now() - from) + 'ms'))
    execFile(process.env.LAB_ROOT + '/janelas', (_, out) => console.log(out.trimEnd()))
    execFile('/bin/ps', ['-Aceo', 'pcpu,comm', '-r'], (_, out) => console.log('      busiest', out.split('\n').slice(1, 6).map((l) => l.trim()).join(' · ')))
  }
  gateSaid.kind = r.kind
  return r
}
if (!process.env.LAB_DIAG) {
  ;(cp as any).execFileSync = function (this: unknown, file: string, args?: string[], ...rest: unknown[]) {
    const from = performance.now()
    let threw = ''
    try { return (sync1 as any).call(this, file, args, ...rest) } catch (e) { threw = ' threw ' + String((e as any).code ?? (e as any).status ?? e).slice(0, 30); throw e } finally {
      const ms = Math.round(performance.now() - from)
      if (String(file).includes('skyberga-') && (threw || ms > 250)) console.log('   helper', String(file).split('/').pop(), (args ?? []).filter((a) => String(a).startsWith('--')).join(''), ms + 'ms' + threw)
    }
  }
  syncBuiltinESMExports()
}
const helpers: string[] = []
const helpersSince = () => { const lines = helpers.splice(0); if (lines.length) console.log('          helpers ' + lines.join(' · ')) }
if (DIAG) {
  const name = (file: unknown) => String(file).split('/').pop()!.replace('skyberga-', '')
  const sync0 = cp.execFileSync
  const spawn0 = cp.spawn
  ;(cp as any).execFileSync = function (this: unknown, file: string, args?: string[], ...rest: unknown[]) {
    const from = performance.now()
    try { return (sync0 as any).call(this, file, args, ...rest) } finally {
      if (String(file).includes('skyberga-')) helpers.push(at().trim() + ' ' + name(file) + ' ' + (args ?? []).filter((a) => String(a).startsWith('--')).join('') + ' ' + Math.round(performance.now() - from) + 'ms')
    }
  }
  ;(cp as any).spawn = function (this: unknown, file: string, ...rest: unknown[]) {
    const from = performance.now()
    const child = (spawn0 as any).call(this, file, ...rest)
    if (String(file).includes('skyberga-executor')) child.stdout?.once('data', () => helpers.push(at().trim() + ' executor ready ' + Math.round(performance.now() - from) + 'ms'))
    return child
  }
  syncBuiltinESMExports()
  const proto = Object.getPrototypeOf(controller)
  for (const name of ['failJob', 'endUncertain']) {
    const original = proto[name]
    proto[name] = function (job: any, ...rest: any[]) {
      const lines = (new Error().stack ?? '').split('\n').slice(2, 7).map((l) => /session-controller\.ts:(\d+)/.exec(l)?.[1]).filter(Boolean).join('<')
      console.log(at(), '  ' + name, name === 'failJob' ? rest[0] : rest[1], 'from lines', lines, 'dispatched', !!job.dispatched, 'place asked', String(job.place).slice(-6))
      return original.call(this, job, ...rest)
    }
  }
  const deps = (controller as any).deps
  const resolve0 = deps.resolve
  const dispatch0 = deps.dispatch
  if (resolve0) deps.resolve = async (intent: any, signal: any) => {
    const from = performance.now()
    const o = await resolve0(intent, signal)
    console.log(at(), '  resolve', intent.action, 'ms', Math.round(performance.now() - from), o && 'intent' in o ? 'geometry left ' + Math.round(o.geometryExpiresAt - performance.now()) + ' place ' + String(o.place?.()).slice(-6) : JSON.stringify(o))
    helpersSince()
    return o
  }
  deps.dispatch = async (observed: any, signal: any, allow: any) => {
    const from = performance.now()
    let allowed = -1
    const a = await dispatch0(observed, signal, (ready: any) => {
      const ok = allow(ready)
      allowed = performance.now()
      console.log(at(), '  write allowed', ok, 'geometry left', Math.round(observed.geometryExpiresAt - performance.now()))
      return ok
    })
    console.log(at(), '  dispatch', observed.intent.action, 'ms', Math.round(performance.now() - from), 'after allow', allowed < 0 ? 'never' : Math.round(performance.now() - allowed), JSON.stringify(a))
    helpersSince()
    return a
  }
}
controller.subscribe((s: any, e: any, p: any) => {
  overlay.render(s, e, p)
  bar.session = s
  for (const send of bar.pages) send('session', s)
  if (s.pauseReason || s.error) console.log('   session', s.state, s.pauseReason ?? s.error)
})
runtime.ensureGuard()
overlay.restart()
await until(() => runtime.guard?.health().tapActive, 10000)
console.log('guard', JSON.stringify(runtime.guard?.health()))
if (!check((await controller.command(owner, { type: 'start', conversationId: 'chat' })).ok, 'session open')) process.exit(1)
const direct = liveDirectFor(core)
const steps = createStepWork({
  work, hold, sessions: controller,
  ...createStepHands({
    allowAct: () => core.values().allowAct, appsAllowed: core.appsAllowed, checkCapture,
    metadata: driver.metadata, direct,
    snapshot: async (read: any, signal: any) => {
      const from = performance.now()
      const seen = await driver.snapshot(read, signal).catch((e: Error) => { console.log('   reading threw', e.message); return null })
      if (DIAG && seen?.appName === 'Safari') {
        const b = sightOf(seen)
        const page = inPage(seen.nodes)
        console.log(at(), 'read ms', Math.round(performance.now() - from), 'nodes', seen.nodes.length, 'in page', page.filter(Boolean).length, 'content', b.content.slice(-6), 'page', b.pageContent?.slice(-6) ?? null, 'title', JSON.stringify(seen.windowTitle))
        if (last?.appName === 'Safari' && sightOf(last).content !== b.content) for (const line of diffNodes(last, seen).slice(0, 30)) console.log('          ' + line)
        if (b.pageContent && !pageShown) { pageShown = true; console.log('          page nodes', JSON.stringify(seen.nodes.filter((_: any, i: number) => page[i]).map(tuple))) }
      } else if (seen && last && seen.appName === 'Safari' && last.appName === 'Safari' && !forms.length) {
        const a = sightOf(last), b = sightOf(seen)
        if (a.content !== b.content) {
          const changes = seen.nodes.filter((node: any, idx: number) => {
            const old = last.nodes[idx]
            return !old || ['role', 'title', 'description', 'label'].some((k) => old[k] !== node[k])
          }).map((node: any) => node.role)
          console.log('   before send: changed roles', JSON.stringify([...new Set(changes)]), 'page unchanged', a.pageContent === b.pageContent, 'same identity', a.window.identity === b.window.identity)
        }
      }
      last = seen ?? last
      if (!seen) console.log('   empty reading, ms', Math.round(performance.now() - from), signal.aborted ? 'cut' : '')
      return seen
    },
    submit: async (intent: any, turn: string, only: any) => {
      const target = { appPid: intent.target.appPid, windowId: intent.target.windowId }
      if (DIAG) { helpers.length = 0; console.log(at(), ' submit', intent.action, intent.target.semantic.redactedLabel, 'place', String(only.place).slice(-6), 'focus', JSON.stringify(driver.focus(target))); helpers.length = 0 }
      const r = await Promise.resolve().then(() => runtime.submit(intent, turn, only)).catch((e: Error) => { console.log('   submit threw', e.message); throw e })
      if (DIAG) {
        console.log(at(), ' result', r.status, r.error ?? '', r.verification, r.observedSummary ?? '', 'focus', JSON.stringify(driver.focus(target)))
        execLog()
        if (r.status !== 'completed') for (const ms of [250, 900]) setTimeout(() => console.log(at(), ' focus later', JSON.stringify(driver.focus(target))), ms)
      }
      if (r.status !== 'completed') console.log('   action', intent.action, intent.target.semantic.redactedLabel, r.status, r.error, r.observedSummary ?? '')
      return r
    },
    finishTurn: (g: any, t: string) => runtime.finishTurn(g, t), signalFor: controller.signalFor.bind(controller),
  } as any),
})
let last: any
let pageShown = false
const nodes = (name: string) => console.log('   nodes ' + name, JSON.stringify(last?.nodes.map((n: any) => [n.role, n.label, n.title, n.description, n.enabled])).slice(0, 1800))
const requests: string[] = []
const told: string[] = []
let provider: any
let streams = 0
const handoff = createLiveHandoff({
  send: (_: any, text: string) => requests.push(text) > 0, steps,
  tell: (text: string) => live.tell(text), session: () => controller.grant()?.sessionId ?? null,
})
const live: any = createLiveController({
  grant: () => controller.grant(), consent: () => true, blocked: () => null,
  connect: async (_: any, __: any, events: any) => {
    provider = events
    streams++
    return { audio: () => true, frame: () => true, tell: (t: string) => told.push(t) > 0, mute() {}, interrupt() {}, close() {} }
  },
  openAudio: async () => ({ play: () => true, async interrupt() {}, mute() {}, close() {} }),
  capture: async () => null, heard: handoff.hear, cancelTools() {},
  tool: createLiveToolBridge({
    context: () => ({ grant: controller.grant()!, allowAct: core.values().allowAct, target: null }),
    submit: async () => ({ ok: true }), direct, askBot: handoff.ask, botWorking: handoff.working, acted: handoff.forget,
  } as any),
} as any)
live.sync(controller.grant())
controller.subscribe(followSession(live))
live.subscribe((s: any) => s.broadcast.active && handoff.flush())

async function barUp(mode = 'shown') {
  barDown()
  bar.layout = []
  bar.frame = null
  const proc = spawn('/Applications/Barra.app/Contents/MacOS/Barra', ['http://127.0.0.1:8765/barra/contagem.html', mode])
  bar.proc = proc
  createInterface({ input: proc.stdout! }).on('line', (line) => {
    const m = /^frame (-?\d+) (-?\d+)/.exec(line)
    if (m) bar.frame = { x: Number(m[1]), y: Number(m[2]) }
  })
  const up = await until(() => bar.pages.size > 0 && (mode === 'hidden' || bar.layout.length > 0), 25000)
  console.log('   bar', mode, up ? 'is up' : 'did not come up', 'pages', bar.pages.size, 'buttons', JSON.stringify(bar.layout.map((b: any) => b.name)))
  return up
}
function barDown() {
  bar.proc?.kill()
  bar.proc = undefined
}
// A press on a button of the bar, made by another program the way an assistive tool makes it.
async function press(name: string, only = false) {
  await until(() => bar.layout.some((b: any) => b.name === name), 3000)
  const b = bar.layout.find((b: any) => b.name === name)
  const at = b && bar.frame ? [bar.frame.x + b.x + b.width / 2, bar.frame.y + b.y + b.height / 2].map((n) => String(Math.round(n))) : []
  let out = ''
  try { out = execFileSync(process.env.LAB_ROOT + '/clicar', [String(bar.proc?.pid), name, only ? 'find' : 'press', ...at], { encoding: 'utf8' }).trim() } catch (e) { out = 'failed ' + String((e as any).stdout ?? e).trim() }
  console.log('   ' + (only ? 'looked for' : 'asked to press') + ' "' + name + '" from outside:', out, '· the page has it at', at.join(' ') || 'nowhere')
  if (!only) bar.presses++
  if (!out.includes('on top true')) bar.covered++
  return out.startsWith(only ? 'found' : 'pressed')
}
// A picture of the screen, taken outside this app by whoever started the proof.
const shot = async (name: string) => {
  const png = process.env.LAB_OUT + '/' + name + '.png'
  rmSync(png, { force: true })
  writeFileSync(process.env.LAB_OUT + '/pede-' + name, '')
  await until(() => existsSync(png), 3000)
}
const wire = (x: any) => JSON.parse(JSON.stringify(x))
const ask = desktopRequest({runtime, steps, current: core.current, binding: () => ({...owner, teamId:'team'}), cloudConsent: () => true, browserAllowed: () => false} as any)
const request = async (op: string, fields?: object) => wire(await ask(wire({op, ...fields, teamId:'team', owner})))
const begin = async (list: object[], turn: string) => {
  let raw: any = { steps: list }
  for (;;) {
    const result = await handleSkybergaSteps({
      raw, ctx: { ...owner, sessionId: 'chat', teamId:'team', turnKey: turn, turnOrigin: 'user' } as any,
      enabled: () => true, mark: async () => {},
      resolveLink: async () => {
        const status = await request('status')
        return { grant: status.grant, steps: status.steps && status.recipients, request }
      },
    })
    if (result.isError) throw new Error('tool refused: ' + result.content[0]?.text)
    const r = result.structuredContent as any
    if (r.status !== 'running' && r.status !== 'paused') return r
    if (r.status === 'paused') await until(() => !work.paused())
    raw = { work: r.work }
  }
}
const end = async (id: Promise<any>, name: string) => {
  const r = await id
  console.log('   ' + name, r.status, r.steps.map((s: any) => s.status + (s.reason ? '(' + s.reason + ')' : '') + ' ' + s.ms).join(', '))
  return r
}
const type = (label: string, text: string) => ({ action: 'type', role: 'AXTextField', label, text })
const send = (label: string, what: string, to: string) => ({ action: 'click', role: 'AXButton', label, ends: 'send', what, to })
const chat = (text: string) => [{ action: 'open_app', app: 'Recados' }, { action: 'click', role: 'AXButton', label: 'Bia' }, type('Message', text), send('Deliver', 'message', 'Bia')]
const note = (text: string) => [{ action: 'switch_app', app: 'TextEdit' }, { action: 'type', role: 'AXTextArea', text }, { action: 'keys', keys: 'cmd+s', what: 'note', to: 'nota.txt' }]

async function whole(kind: string) {
  console.log('## ' + kind)
  const from = performance.now()
  rmSync('/tmp/recados.txt', { force: true }); writeFileSync('/tmp/nota.txt', ''); execFileSync('/usr/bin/open', ['-a', 'TextEdit', '/tmp/nota.txt']); await wait(3000); forms.length = 0
  const site = await end(begin([{ action: 'open_url', url: 'http://127.0.0.1:8765/form' }, type('Name', 'Ana'), type('Email', 'ana at lab'), send('Send form', 'form', '127.0.0.1')], kind), 'site')
  let seen = site.screen
  if (kind.startsWith('cold')) {
    const numberSeen = !!number && seen?.controls.some((c: any) => c.label === number)
    console.log('cold result', kind, site.status, site.steps?.[1]?.status, forms.length, numberSeen, Math.round(performance.now() - from))
    check(site.status === 'done' && forms.length === 1 && forms[0] === 'Ana|ana at lab' && numberSeen, kind + ': form arrived once and the number was seen')
    return
  }
  for (let i = 0; i < 10 && !seen?.controls.some((c: any) => /^\d{12}$/.test(c.label)); i++) { await wait(300); seen = (await end(begin([], kind), 'look')).screen }
  check(forms.length === 1 && forms[0] === 'Ana|ana at lab', kind + ': the form arrived once, whole ' + JSON.stringify(forms))
  const found = seen?.controls.map((c: any) => c.label).find((l: string) => /^\d{12}$/.test(l)) ?? ''
  if (!check(number && found === number, kind + ': the Bot got the whole number from the page')) return
  const before = steps.current().work
  const id = begin([...chat('Your number is ' + found), ...note('Number ' + found)], kind)
  check(await until(() => steps.current()?.work !== before && (hold.current()?.what === 'message' && bar.painted > 0 || steps.current()?.status === 'failed'), 60000), kind + ': the message was written')
  await wait(300)
  const paused = performance.now()
  check(await press('Pausar') && await until(() => work.paused(), 3000), kind + ': paused by the button on the bar')
  execFileSync('/usr/bin/open', ['-a', 'Safari'])
  await wait(1500)
  if (kind === 'typed') await shot('pausado')
  check(file('/tmp/recados.txt') === '', kind + ': nothing was sent while paused')
  check(await press('Continuar') && await until(() => !work.paused(), 5000), kind + ': continued by the button on the bar')
  console.log('   paused for ms', Math.round(performance.now() - paused))
  let r = await end(id, 'message, cut by the pause')
  check(file('/tmp/recados.txt') === '', kind + ': nothing was sent from the other window')
  if (r.status !== 'done') {
    // Nothing is written here for after the pause: the work's own record says what is left.
    const { left } = r
    console.log('   left', JSON.stringify(left.map((s: any) => [s.action, s.app ?? s.label ?? s.keys ?? ''])))
    check(left.length > 0, kind + ': the record says what is left')
    r = await end(begin(left, kind), 'message and note, from the record')
  }
  const onDisk = file('/tmp/nota.txt') === 'Number ' + number
  const save = r.steps.at(-1)!
  console.log('   save step', JSON.stringify(save), 'on the disk at that moment', onDisk, 'title', JSON.stringify(last?.windowTitle))
  check(r.steps.some((s: any) => s.sentItem === true), kind + ': product saw a new matching sent item')
  check(save.saved ? onDisk : save.status === 'uncertain', kind + ': saved is only said with a sign of it')
  check(save.saved, kind + ': the app itself saw the note saved')
  await until(() => file('/tmp/nota.txt') !== '', 2000)
  check(r.status === 'done', kind + ': every step ended well')
  check(file('/tmp/recados.txt') === 'Bia:Your number is ' + number + '\n', kind + ': Bia got it once: ' + JSON.stringify(file('/tmp/recados.txt')))
  check(file('/tmp/nota.txt') === 'Number ' + number, kind + ': the note is saved: ' + JSON.stringify(file('/tmp/nota.txt')))
  console.log('   whole ms', Math.round(performance.now() - from))
}
async function reset() {
  for (const app of ['Recados', 'TextEdit', 'Safari']) try { execFileSync('/usr/bin/pkill', ['-x', app]) } catch {}
  await wait(1500)
}

check(await barUp() && await press('Pausar', true), 'the bar is on the screen and its buttons can be reached from outside')
await shot('barra')
if (DIAG) {
  const form = () => [{ action: 'open_url', url: 'http://127.0.0.1:8765/form' }, type('Name', 'Ana'), type('Email', 'ana at lab'), send('Send form', 'form', '127.0.0.1')]
  for (let i = 0; i < 7; i++) {
    console.log('## diag form ' + i)
    writeFileSync('/tmp/nota.txt', ''); execFileSync('/usr/bin/open', ['-a', 'TextEdit', '/tmp/nota.txt']); await wait(3000)
    forms.length = 0; last = undefined; pageShown = false
    const r = await end(begin(form(), 'diag' + i), 'site')
    execLog()
    await wait(1200)
    console.log('   forms', JSON.stringify(forms), r.status)
    await reset()
  }
  for (let i = 0; i < 2; i++) {
    console.log('## diag focus only ' + i)
    forms.length = 0; last = undefined; pageShown = false
    await end(begin([{ action: 'open_url', url: 'http://127.0.0.1:8765/form' }], 'focus' + i), 'open')
    for (let k = 0; k < 14; k++) { await begin([], 'focus' + i); await wait(250) }
    await end(begin([{ action: 'click', role: 'AXTextField', label: 'Name' }], 'focus' + i), 'focus by click')
    execLog()
    for (let k = 0; k < 6; k++) { await begin([], 'focus' + i); await wait(250) }
    await reset()
  }
  console.log('DIAG END')
  await controller.shutdown(); runtime.dispose(); overlay.dispose(); process.exit(0)
}
try {
  if (typeof (globalThis as any).timing === 'function') {
    for (let i = 1; i <= 5; i++) {
      await whole('cold-' + i)
      ;(globalThis as any).timing()
      await reset()
    }
    console.log(bad ? bad + ' checks failed' : 'ALL PASSED')
    barDown()
    await controller.shutdown(); runtime.dispose(); overlay.dispose(); process.exit(bad ? 1 : 0)
  }
  await whole('typed')
  await reset()
  const scope = () => { const g = controller.grant()!; return { sessionId: g.sessionId, generation: g.generation } }
  const config = { provider: 'gemini_live', credentialSource: 'byok', voiceEnabled: true, videoEnabled: false, maxFps: 0 }
  check((await live.command({ type: 'startLive', ...scope(), config })).ok, 'Live is on the air (simulated provider)')
  const request = 'Fill in the test site, send it, and take the number to Bia and to a note'
  provider.caption('user', request)
  check((await provider.tool({ id: 'call-1', tool: 'ask_bot', input: {} })).ok && requests.length === 1 && requests[0] === request, 'the words said went to the Bot once')
  await whole('said')
  check(streams === 2 && live.snapshot()?.broadcast.active, 'Live went off with the pause and came back')
  check(told.length >= 2 && told.some((t) => t.includes('a new sent item with the same text')), 'Live was told how the steps ended')
  console.log('   told', told.at(-1)?.slice(60, 420))
  check(!told.some((t) => /"to":"nota.txt","result":"(done|clicked|on the screen)/.test(t)), 'Live never says the note was saved by a change alone')
  console.log('## recipient')
  await reset()
  rmSync('/tmp/recados.txt', { force: true })
  const asked = begin(chat('Cancel me'), 'cancel')
  check(await until(() => hold.current() && bar.painted > 0, 40000), 'the bar shows the countdown of the message')
  await wait(400)
  const shownFor = Math.round(performance.now() - bar.painted)
  const pressed = await press('Cancelar')
  const cancelled = await end(asked, 'cancel')
  check(pressed && cancelled.status === 'cancelled' && !file('/tmp/recados.txt'), 'Cancel pressed on the bar, ' + shownFor + ' ms into the countdown, stopped the send')
  await reset()
  // With no bar, and with a bar that is there but never drawn, nothing may go out.
  barDown()
  await until(() => bar.pages.size === 0, 5000)
  let from = performance.now()
  const alone = await end(begin(chat('Nobody saw this'), 'no-bar'), 'no bar')
  check(alone.status === 'cancelled' && !file('/tmp/recados.txt'), 'with no bar nothing is sent (ended ' + Math.round(performance.now() - from) + ' ms after it was asked)')
  await reset()
  await barUp('hidden')
  from = performance.now()
  const unseen = await end(begin(chat('Nobody saw this either'), 'hidden-bar'), 'bar never drawn')
  check(unseen.status === 'cancelled' && !file('/tmp/recados.txt') && !bar.painted, 'a bar that is never drawn sends nothing (pages ' + bar.pages.size + ', the send step ended after ' + unseen.steps.at(-1)?.ms + ' ms)')
  await reset()
  check(await barUp() && await press('Pausar', true), 'the bar is back on the screen')
  const right = begin(chat('Only Bia'), 'r-right')
  if (await until(() => hold.current() && bar.painted > 0, 40000)) await shot('contagem')
  await end(right, 'the right conversation')
  nodes('after the send')
  check(file('/tmp/recados.txt') === 'Bia:Only Bia\n', 'the right conversation gets it once ' + JSON.stringify(file('/tmp/recados.txt')))
  await reset()
  for (const when of ['before writing', 'while counting']) for (let i = 0; i < 5; i++) {
    rmSync('/tmp/recados.txt', { force: true })
    execFileSync('/usr/bin/open', ['-a', 'Recados']); await wait(1200); openChat('Bia'); await wait(200)
    const before = steps.current().work
    const id = begin(chat('For Bia ' + i), 'r-' + when.replace(' ', '-') + i)
    await until(() => steps.current()?.work !== before && (when === 'while counting' ? hold.current() : (steps.current()?.steps.length ?? 0) >= 2), 30000)
    await wait(i * 60)
    const reached = steps.current()?.steps.length ?? 0
    openChat('Caio')
    const r = await end(id, when + ' ' + i)
    check(!file('/tmp/recados.txt').includes('Caio'), when + ' ' + i + ': nothing reached Caio (after ' + reached + ' steps) ' + JSON.stringify(file('/tmp/recados.txt')))
    check(reached >= 2, when + ' ' + i + ': the change came during the work')
    check(r.status !== 'done' || file('/tmp/recados.txt').startsWith('Bia'), when + ' ' + i + ': no false done')
    await reset()
  }
  check(bar.covered === 0, 'each button was on top at its own place on the screen when it was looked for or pressed (' + bar.presses + ' presses, ' + bar.covered + ' times not on top)')
} catch (e) { check(false, String((e as Error).stack)) }
console.log(bad ? bad + ' checks failed' : 'ALL PASSED')
barDown()
await controller.shutdown(); runtime.dispose(); overlay.dispose(); process.exit(bad ? 1 : 0)
