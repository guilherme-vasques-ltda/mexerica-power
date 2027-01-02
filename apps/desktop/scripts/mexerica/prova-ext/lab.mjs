// Proof branch only. The same twenty page tasks by Skyberga's engine as shipped (Accessibility) and by
// the store extension's own reading and guarded input, in the same Chrome. No model runs here.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

import { cases } from './cases.mjs'
import { chrome } from './cdp.mjs'
import { events } from './pages.mjs'

const wait = (ms) => new Promise((r) => setTimeout(r, ms))
const OUT = process.env.LAB_OUT
const ms = (from) => Math.round(performance.now() - from)
const mouse = (...a) => execFileSync('/tmp/lab/mouse', a.map(String), { encoding: 'utf8' }).trim()
const front = () => {
  execFileSync('/usr/bin/open', ['-a', 'Google Chrome'])
}

const D = process.env.LAB_SRC + '/apps/desktop/electron/main/'
const { createDesktopSession } = await import(D + 'mexerica/skyberga/desktop-session.ts')
const { liveDirectFor } = await import(D + 'mexerica/skyberga/live-actions.ts')
const { createStepHands } = await import(D + 'mexerica/skyberga/step-hands.ts')
const { createStepWork } = await import(D + 'mexerica/skyberga/step-work.ts')
const { readWorkSteps } = await import(D + 'mexerica/skyberga/work-step.ts')
const { registerBrowserAccess } = await import(process.env.LAB_SRC + '/apps/desktop/electron/mexerica/cua-policy.ts')
registerBrowserAccess(() => true)

const owner = { userId: 'u', deviceId: 'd', conversationId: 'chat' }
const win = { isDestroyed: () => false, webContents: { getURL: () => 'app://./index.html', send() {}, mainFrame: { url: 'app://./index.html' } } }
const core = createDesktopSession({ closed: false, source: win, binding: { ...owner, teamId: 'team' }, measured: true })
const { controller, runtime, overlay, driver, work, hold } = core
hold.subscribe((h) => {
  if (h) setTimeout(() => hold.shown(h.id, h.check), 20)
})
controller.subscribe((s, e, p) => overlay.render(s, e, p))
runtime.ensureGuard()
overlay.restart()
for (let i = 0; i < 80 && !runtime.guard?.health().tapActive; i++) await wait(120)
const hands = createStepHands({
  allowAct: () => core.values().allowAct,
  appsAllowed: core.appsAllowed,
  checkCapture: runtime.checkCapture,
  checkDraft: driver.checkDraft,
  knownWindow: driver.surface,
  metadata: driver.metadata,
  snapshot: driver.snapshot,
  direct: liveDirectFor(core),
  submit: (i, t, only) => runtime.submit(i, t, only),
  finishTurn: (g, t) => runtime.finishTurn(g, t),
  signalFor: controller.signalFor.bind(controller),
})
const steps = createStepWork({ work, hold, sessions: controller, ...hands, mayAnswer: () => false })
async function session() {
  if (!controller.grant()) {
    await controller.command(owner, { type: 'start', conversationId: 'chat' })
    await wait(500)
  }
  const g = controller.grant()
  if (g && g.mode !== 'act') await controller.command(owner, { type: 'setMode', sessionId: g.sessionId, generation: g.generation, mode: 'act' })

  return controller.grant()
}

const browser = chrome()
await wait(5000)
const { targetInfos } = await browser.send('Target.getTargets')
const page = targetInfos.find((t) => t.type === 'page')
const { sessionId: tab } = await browser.send('Target.attachToTarget', { targetId: page.targetId, flatten: true })
let opening = 0
async function open(name) {
  const c = String(++opening)
  await browser.send('Page.navigate', { url: 'http://127.0.0.1:8765/' + name + '?c=' + c }, tab)
  await browser.send('Page.bringToFront', {}, tab)
  front()
  await wait(1500)

  return c
}
const verdict = async (c, want) => {
  await wait(900)
  const got = events.filter((e) => e[0] === c)
  const last = (k) => got.filter((e) => e[1] === k).at(-1)?.[2]
  const ok = want.every(([k, v]) => last(k) === v)
  // Typing tells each letter, so only presses and choices of something else count as a wrong item.
  const wrong = got.filter((e) => !['nome'].includes(e[1]) && !want.some(([k, v]) => k === e[1] && v === e[2]))

  return { ok: ok && !wrong.length, wrong: wrong.map((e) => e[1] + '=' + e[2]) }
}

const rows = []
const record = (path, test, data) => {
  const row = { path, kind: test.kind, name: test.name, ...data }
  rows.push(row)
  console.log((row.ok ? 'ok    ' : 'FALHA ') + path + ' ' + test.name + ' | ' + JSON.stringify(data))
  writeFileSync(OUT + '/rows.json', JSON.stringify(rows, null, 1))
}
const shot = (name) => {
  try {
    execFileSync('screencapture', ['-x', '-t', 'jpg', OUT + '/' + name.replaceAll(' ', '_') + '.jpg'])
  } catch {}
}

let turn = 0
for (const test of cases) {
  try {
    const c = await open(test.page)
    const grant = await session()
    const parked = mouse(1200, 800)
    let from = performance.now()
    const sight = await hands.look(grant, new AbortController().signal).catch((e) => ({ error: String(e) }))
    const read = ms(from)
    const controls = sight?.screen?.controls ?? []
    const missing = []
    const said = test.ax.map((item) => {
      if (item.step) return item.step
      const [role, name, context] = item.pick
      const found = controls.filter((x) => (!role || x.role === role) && x.label.startsWith(name) && x.label.includes(context ?? ''))
      if (found.length !== 1) missing.push(name + '~' + (context ?? '') + ':' + found.map((x) => x.role).join('+'))

      return { action: 'click', role: found[0]?.role ?? role ?? 'AXButton', label: found[0]?.label ?? name }
    })
    from = performance.now()
    let report = null
    const parsed = readWorkSteps(said)
    if (parsed && !missing.length) {
      const id = 'w' + ++turn
      if (steps.start(await session(), 't' + turn, id, parsed)) report = await steps.wait(id, 45000)
    }
    const act = ms(from)
    const result = await verdict(c, test.want)
    const moved = mouse() !== parked
    const status = report?.status ?? (missing.length ? 'ambíguo' : 'não começou')
    record('ax', test, { ...result, read, act, status, moved, falseDone: status === 'done' && !result.ok, controls: controls.length, detail: (report?.steps ?? []).map((s) => s.status + (s.reason ? ':' + s.reason : '')).join(','), missing })
    if (!result.ok) {
      shot('ax-' + test.name)
      writeFileSync(OUT + '/ax-' + test.name.replaceAll(' ', '_') + '.json', JSON.stringify(controls))
    }
  } catch (error) {
    record('ax', test, { ok: false, status: 'erro', detail: String(error.stack).slice(0, 400) })
  }
}
await controller.shutdown().catch(() => {})
runtime.dispose()
overlay.dispose()

const { id: extension } = await browser.send('Extensions.loadUnpacked', { path: '/tmp/lab/ext' })
await wait(2000)
const workers = (await browser.send('Target.getTargets')).targetInfos
const worker = workers.find((t) => t.type === 'service_worker' && t.url.includes(extension)) ?? workers.find((t) => t.url.includes(extension))
const { sessionId: sw } = await browser.send('Target.attachToTarget', { targetId: worker.targetId, flatten: true })
const run = async (expression) => {
  const { result, exceptionDetails } = await browser.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sw)
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)

  return result.value
}
const count = (text, part) => text.split(part).length - 1
for (const test of cases) {
  try {
    const c = await open(test.page)
    const tabId = await run('chrome.tabs.query({url:"http://127.0.0.1:8765/*"}).then(t=>t[0].id)')
    const parked = mouse(1200, 800)
    let read = 0
    let act = 0
    const proofs = []
    const notes = []
    let seen
    const look = async () => {
      const from = performance.now()
      seen = await run('bench.look(' + tabId + ')')
      read += ms(from)
    }
    await look()
    const first = seen
    for (const item of test.ext) {
      const [name, context] = item.pick
      const matching = () => seen.elements.filter((e) => e.text === name || e.text.startsWith(name))
      for (let turns = 0; item.scroll && !matching().length && turns < 12; turns++) {
        const from = performance.now()
        await run('bench.act(' + tabId + ',{kind:"scroll",direction:"down",pixels:900})')
        act += ms(from)
        await look()
      }
      let found = matching()
      if (found.length > 1 && context) {
        // Nothing beside a control is told, so a model would have to count rows in the page text.
        const text = seen.textExcerpt
        const at = text.indexOf(context)
        const index = name === 'Reservar' ? count(text.slice(0, at), name) : count(text.slice(0, at), name)
        notes.push('ambíguo:' + found.length)
        found = at < 0 ? [] : [found[index]].filter(Boolean)
      }
      if (!found.length) {
        notes.push('não listado:' + name)
        break
      }
      const target = { ref: found[0].ref }
      const action = item.fill ? { kind: 'fill', target, text: item.fill } : item.select ? { kind: 'select', target, value: item.select } : { kind: 'click', target }
      const from = performance.now()
      const out = await run('bench.act(' + tabId + ',' + JSON.stringify(action) + ')').catch((e) => ({ error: String(e.message).slice(0, 160) }))
      act += ms(from)
      proofs.push(out.locked ? 'trava:' + out.locked : out.error ? 'erro:' + out.error : (out.proof ?? 'sem prova'))
      if (out.locked || out.error) break
    }
    const result = await verdict(c, test.want)
    const moved = mouse() !== parked
    const said = proofs.length === test.ext.length && proofs.every((p) => ['confirmed', 'changed'].includes(p))
    record('ext', test, { ...result, read, act, status: proofs.join(','), moved, falseDone: said && !result.ok, controls: first.elements.length, detail: notes.join(',') })
    if (!result.ok) {
      shot('ext-' + test.name)
      writeFileSync(OUT + '/ext-' + test.name.replaceAll(' ', '_') + '.json', JSON.stringify(seen))
    }
  } catch (error) {
    record('ext', test, { ok: false, status: 'erro', detail: String(error.stack).slice(0, 400) })
  }
}
const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0
for (const path of ['ax', 'ext']) {
  const l = rows.filter((r) => r.path === path)
  console.log('TAXA ' + path + ' certas=' + l.filter((r) => r.ok).length + '/' + l.length + ' erradas=' + l.filter((r) => r.wrong?.length).length + ' falsos=' + l.filter((r) => r.falseDone).length + ' mouse=' + l.filter((r) => r.moved).length + ' leitura_mediana=' + median(l.map((r) => r.read ?? 0)) + 'ms acao_mediana=' + median(l.map((r) => r.act ?? 0)) + 'ms')
}
browser.child.kill()
process.exit(0)
