import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from '../desktop-sign-in.ts'
import { openApp, openPanel, quitApp } from '../packaged-mac-app.ts'
import { artifacts, stopAll, until } from '../processes.ts'
import { startStack } from '../stack.ts'
import { check, destinations, entries, filesAfter, flags, hosts, journey } from './destinations.mjs'
import { transport } from './transport.mjs'

if (process.platform !== 'darwin' || process.env.GITHUB_ACTIONS !== 'true' || !process.env.RUNNER_TEMP) process.exit(2)
const mode = process.argv[3]
const limit = Number(process.argv[4])
const cold = limit === 20 && mode === 'deterministic' && process.env.REPLAY_COLD === '1'
if (!['free', 'local', 'deterministic'].includes(mode) || (![1, 4, 42].includes(limit) && !cold)) process.exit(2)

const desktop = join(homedir(), 'Desktop')
const initial = entries(desktop)
const out = (key, data) => console.log(`REPLAY ${key} ${JSON.stringify({ mode, limit, ...data })}`)
const watch = join(artifacts, 'replay-events.jsonl')
const selection = join(artifacts, 'replay-selection.json')
const state = (page) => page.evaluate(async () => {
  const s = await window.mexericaSkyberga.session.getSnapshot()
  return s?.state ?? 'missing'
})
const caseEvents = (id) => (existsSync(watch) ? readFileSync(watch, 'utf8').split('\n') : [])
  .flatMap((line) => { try { return [JSON.parse(line)] } catch { return [] } })
  .filter((e) => e.id === id)
const pids = (name) => String(spawnSync('pgrep', ['-x', name], { encoding: 'utf8' }).stdout ?? '')
  .trim().split(/\s+/).map(Number).filter((p) => Number.isSafeInteger(p) && p > 1)
const appLog = join(artifacts, 'app.log')
const keyTimes = (log, from) => log.split('\n').flatMap((line) => {
  const match = /(?:^|\s)BENCH_KEY \{"at":(\d+),"ms":(-?\d+),"started":(true|false),"parts":(\d+)\}\s*$/.exec(line)
  return match && Number(match[1]) >= from ? [[Number(match[2]), match[3] === 'true', Number(match[4])]] : []
})
const kill = (name) => pids(name).filter((p) => { try { process.kill(p, 'SIGKILL'); return true } catch { return false } })

let app, panel, site, link
let stage = 'startup'
let row, loaded
let completed = 0
let started = 0
const finished = []
const begin = Date.now()
try {
  site = await destinations(({ service, batch }) => {
    if (limit > 1 && !cold && row?.number === 2 && service === 2 && row.batch === batch) setTimeout(() => link?.cut(), 25)
  })
  stage = 'hosts'
  const hostsResult = spawnSync('sudo', ['tee', '-a', '/etc/hosts'], { input: `127.0.0.1 ${hosts.join(' ')}\n`, stdio: ['pipe', 'ignore', 'ignore'] })
  if (hostsResult.status !== 0) throw new Error('hosts')
  stage = 'stack'
  const stack = await startStack({
    backendStub: {
      preload: join(import.meta.dirname, '../cli-release-stub.ts'),
      env: { LINEAR_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64') },
    },
  })
  link = await transport(stack.apiUrl)
  stage = 'app'
  app = await openApp({ ...stack, apiUrl: link.url })
  stage = 'sign_in'
  await signIn(app.page, stack)
  stage = 'mac'
  let device
  await until('Mac online', async () => {
    const response = await fetch(`${stack.apiUrl}/agent/devices`, { headers: { authorization: `Bearer ${stack.token}` } })
    const value = await response.json()
    const matches = value.devices?.filter(({ deviceId, online }) => online && !stack.agentDeviceIds().includes(deviceId))
    if (matches?.length !== 1) return false
    device = matches[0].deviceId
    return typeof device === 'string'
  })
  link.selectDevice(device)
  stage = 'agent'
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  stage = 'panel'
  await app.page.evaluate(() => window.mexericaSkyberga.settings.update({ enabled: true }))
  await until('panel', async () => {
    if (!['missing', 'stopped'].includes(await state(app.page))) return true
    await app.page.locator('[data-skyberga-entry]').click({ timeout: 10_000 })
    await sleep(1200)
    return !['missing', 'stopped'].includes(await state(app.page))
  }, 90_000)
  panel = await openPanel(app.cdp)
  const expand = async () => {
    const small = await panel.evaluate(`(() => {
      const bar = document.querySelector('[data-skyberga-bar]');
      if (!bar) return false;
      if (bar.getAttribute('data-skyberga-bar') === 'small') {
        bar.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}));
        return true;
      }
      bar.querySelector('button[aria-expanded=false]')?.click();
      return false;
    })()`)
    if (small) await sleep(450)
  }
  stage = 'mode_control'
  await until('acting control', async () => {
    await expand()
    return panel.evaluate(`(() => {
      const button = document.querySelector('[data-mode=act]');
      if (!button || button.matches('[disabled],[data-disabled],[aria-disabled=true]')) return false;
      if (button.getAttribute('aria-checked') !== 'true') button.click();
      return true;
    })()`)
  }, 30_000)
  stage = 'mode_sync'
  await until('act mode', () => app.page.evaluate(async () => (await window.mexericaSkyberga.session.getSnapshot())?.mode === 'act'), 30_000)
  await sleep(500)
  out('ready', { ms: Date.now() - begin, tunnel: link.state().active === 1 })
  stage = 'request'
  const sequence = cold ? Array.from({ length: limit }, (_, i) => 2 + 4 * i) : limit === 1 ? [2] : process.env.REPLAY_SEARCH ? Array.from({ length: 80 }, (_, i) => i + 101) : process.env.REPLAY_FINDER ? [1, 2, 3, 4, 1] : Array.from({ length: limit }, (_, i) => i + 1)
  for (const [turn, n] of sequence.entries()) {
    if (process.env.REPLAY_DEADLINE && Date.now() > Number(process.env.REPLAY_DEADLINE) - 310_000) break
    const id = process.env.REPLAY_FINDER ? turn + 1 : n
    row = { ...journey(n, site.port), mode, id, device, ...(process.env.REPLAY_FINDER && { kind: 'clicks', rounds: [[[0, 'Reservar'], [0, 'Contar']], [[1000, 'Reservar'], [1000, 'Reservar']], [[3000, 'Reservar'], [3000, 'Contar']], [[8000, 'Reservar'], [8000, 'Reservar']]][n - 1] }) }
    if (row.kind === 'finder') {
      const at = [[20, 40, 620, 440], [200, 40, 900, 500], [20, 380, 620, 740], [300, 300, 1000, 740]][n - 1]
      spawnSync('bash', ['-c', `cd ~/Desktop && rm -rf -- * && mkdir Pagas && echo um > 'rascunho 1.txt' && echo dois > 'rascunho 2.txt'; killall Finder; sleep 3; open -a Finder; open ~/Desktop; sleep 2`], { stdio: 'ignore' })
      const moved = spawnSync('osascript', ['-e', `tell application "Finder" to set bounds of front window to {${at}}`], { encoding: 'utf8', timeout: 20_000 })
      out('pause', { n, bounds: at, moved: moved.status, why: String(moved.stderr).slice(0, 120) })
    }
    if (process.env.REPLAY_SEARCH) {
      row = { ...row, kind: 'search', question: `No app Conversas, pesquisa Ana na caixa Buscar e aperta Enter. Lote ${n}.` }
      writeFileSync('/tmp/lab/limite', n % 2 ? '250' : '600')
      spawnSync('open', ['-a', 'Conversas'])
      await sleep(1000)
      spawnSync('/tmp/lab/reset')
      await sleep(500)
    }
    const said = () => readFileSync('/tmp/lab/conversas.log', 'utf8').trim().split('\n')
    const already = process.env.REPLAY_SEARCH ? said().length : 0
    const initialState = await state(app.page)
    if (initialState === 'paused_human') {
      const pauseStart = Date.now()
      while (Date.now() - pauseStart < 65_000 && await state(app.page) === 'paused_human') await sleep(500)
      out('pause', { n, ms: Date.now() - pauseStart, recovered: await state(app.page) !== 'paused_human' })
    }
    if (['paused_human', 'stopped', 'missing'].includes(await state(app.page))) break
    let killed = []
    if (cold) {
      killed = kill('Safari')
      for (let tries = 0; tries < 25 && pids('Safari').length; tries++) await sleep(200)
      // As after the Mac was started: nothing of Safari is left in memory.
      spawnSync('sudo', ['purge'], { stdio: 'ignore', timeout: 60_000 })
    }
    if (!cold && flags[n] === 'browser') killed = kill('Safari')
    if (!cold && flags[n] === 'engine') killed = kill('cua-driver')
    if (killed.length) await sleep(800)
    // Nothing left open by an earlier row: TextEdit is ended without saving, and with no process
    // there is no window and no sheet.
    const textEdit = { wasOpen: kill('TextEdit').length > 0, closed: false }
    for (let tries = 0; tries < 25 && !textEdit.closed; tries++) {
      await sleep(200)
      textEdit.closed = pids('TextEdit').length === 0
      if (!textEdit.closed) kill('TextEdit')
    }
    if (!textEdit.closed) throw new Error('textedit_open')
    const before = entries(desktop)
    const offset = site.ledger.length
    writeFileSync(selection, JSON.stringify(row), { mode: 0o600 })
    await until('composer', async () => {
      await expand()
      return panel.evaluate(`Boolean(document.querySelector('input[type=text]'))`)
    }, 8000)
    const began = Date.now()
    started++
    out('case_start', { n, kind: row.kind, cut: (limit > 1 && !cold ? flags[n] : null) ?? 'none', killed: killed.length })
    await panel.evaluate(`(() => { const input = document.querySelector('input[type=text]'); input.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(row.question)}); input.dispatchEvent(new Event('input',{bubbles:true})); return true })()`)
    await sleep(80)
    await panel.evaluate(`document.querySelector('input[type=text]').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))`)
    let events, ended
    const deadline = Date.now() + 285_000
    do {
      await sleep(200)
      events = caseEvents(id)
      ended = events.find(({ event }) => event === 'end')
    } while (!ended && Date.now() < deadline)
    const elapsed = Date.now() - began
    await sleep(1500)
    // The app's own words for each result, such as "File · Not confirmed".
    await expand()
    const shown = await panel.evaluate(`[...document.querySelectorAll('[data-bar-results] li')].map((li) => li.textContent)`)
    const effects = site.ledger.slice(offset)
    const receipt = effects.find(({ service }) => service === 0)?.receipt
    const outcome = check(row, effects, filesAfter(desktop, before, row, receipt), ended?.answered)
    if (!outcome.failures.length) completed++
    loaded ??= began
    finished.push({ row, receipt, effects, answered: ended?.answered })
    if (process.env.REPLAY_SEARCH) {
      const left = said().slice(already)
      out('case', { n, saiu: left, pesquisou: left.includes('BUSCOU Ana'), rascunhoEnviado: left.some((line) => line.startsWith('ENVIOU')), passos: events.filter(({ event }) => event === 'result').map(({ status, log, ms }) => ({ status, ms, log })), respondeu: Boolean(ended?.answered), foco: (existsSync(appLog) ? readFileSync(appLog, 'utf8') : '').split('\n').flatMap((line) => { const m = /BENCH_FOCUS (\{.*\})/.exec(line); const v = m && JSON.parse(m[1]); return v && v.at >= began ? [[v.at - began, v.ms, v.what, v.said, v.limit]] : [] }) })
      if (!ended) break
      await sleep(1000)
      continue
    }
    const calls = events.filter(({ event }) => event === 'call')
    const results = events.filter(({ event }) => event === 'result')
    const first = calls.find(({ count }) => count > 0)
    const beganAcp = events.find(({ event }) => event === 'start')
    const catalog = events.find(({ event }) => event === 'catalog')
    const reasons = results.flatMap(({ reason, steps, status }) => [reason, ...steps.flatMap(([, why]) => why ?? []), status === 'unavailable' ? status : null]).filter(Boolean)
    const free = events.find(({ event }) => event === 'free')
    const local = events.find(({ event }) => event === 'local')
    const batches = results.map(({ ms, status, log = [] }) => ({ ms, status, log }))
    out('case', {
      id,
      hits: (existsSync(appLog) ? readFileSync(appLog, 'utf8') : '').split('\n').flatMap((line) => {
        const found = /BENCH_(?:HIT|CLICK) (\{.*\})/.exec(line)?.[1]
        const seen = found ? JSON.parse(found) : null
        return seen && seen.at >= began ? [seen.hit] : []
      }),
      pressed: row.kind === 'clicks' ? effects.map(({ values }) => values.button) : undefined,
      desktop: row.kind === 'finder' ? [...entries(desktop)].concat([...entries(join(desktop, 'Pagas')).values()].map((f) => 'Pagas/' + f)) : undefined,
      doubts: batches.flatMap(({ log }, batch) => log.flatMap((step, index) => step.status === 'done' ? [] : [{ batch, index, ...step }])),
      shown,
      answers: (existsSync(appLog) ? readFileSync(appLog, 'utf8') : '').split('\n').flatMap((line) => {
        const found = /BENCH_ANSWER (\{.*\})/.exec(line)?.[1]
        const seen = found ? JSON.parse(found) : null
        return seen && seen.at >= began ? [seen] : []
      }),
      batches,
      keys: keyTimes(existsSync(appLog) ? readFileSync(appLog, 'utf8') : '', began),
      textEdit,
      n, kind: row.kind, ...outcome, elapsed, reply: Boolean(ended?.answered), firstMs: first ? first.at - began : null,
      acpMs: beganAcp ? beganAcp.at - began : null, calls: calls.length, noTarget: events.filter((e) => e.event === 'target_missing').length,
      actions: calls.reduce((a, b) => a + b.count, 0), sendMarked: calls.reduce((a, b) => a + b.sends, 0),
      uncertain: results.filter(({ status }) => status === 'uncertain').length, reasons,
      transportErrors: events.filter(({ event }) => event === 'transport_error').length,
      mcp: results.map(({ http, httpError, jsonRpcError, toolError, initialize, replyShape, commStage }) =>
        ({ http, httpError, jsonRpcError, toolError, initialize, replyShape, commStage })),
      ...(catalog && { catalog: (({ http, httpError, jsonRpcError, toolError, initialize, replyShape, steps, count, reason }) =>
        ({ http, httpError, jsonRpcError, toolError, initialize, replyShape, steps, count, reason }))(catalog) }),
      engineRestarted: flags[n] === 'engine' ? pids('cua-driver').some((p) => !killed.includes(p)) : undefined,
      browserRestarted: flags[n] === 'browser' ? pids('Safari').some((p) => !killed.includes(p)) : undefined,
      disconnect: n === 2 && limit > 1 && !cold ? link.state() : undefined,
      ...(free && { freeCalls: free.calls, denied: free.denied, approvals: free.approvals, paid: free.paid, modelMatch: free.modelMatch }),
      ...(local && { localCalls: local.calls, denied: local.denied, inferences: local.inferences, inferenceMs: local.elapsedMs, modelOutcome: local.endReason }),
    })
    if (!ended || free?.paid || free?.modelMatch === false) break
    await sleep(1000)
  }
  stage = 'score'
  const counts = [0, 1, 2, 3].map((service) => site.ledger.filter((x) => x.service === service).length)
  const finalFiles = finished.filter((x) => x.row.kind === 'chain' && filesAfter(desktop, initial, x.row, x.receipt).fileOK).map((x) => x.row.number)
  out('summary', { completed, started, measured: finished.length, notStarted: limit - started, counts, finalFiles, elapsed: loaded ? Date.now() - loaded : null })
  if (limit === 1 && (completed !== 1 || counts[2] !== 1)) process.exitCode = 3
  if (limit === 4 && (finished.length !== 4 || !counts.some(Boolean) ||
    (mode === 'free' && (finalFiles.length === 0 || counts.some((count) => count === 0))) ||
    finished.filter(({ answered }) => answered).length !== 4)) process.exitCode = 3
  if (limit === 42 && finished.length < limit) process.exitCode = 4
} catch (error) {
  out('interrupted', { stage, why: String(error?.message).slice(0, 300), started, measured: finished.length, completed, notStarted: limit - started })
  process.exitCode = 1
} finally {
  panel?.close()
  if (app) {
    await app.browser.close().catch(() => {})
    await quitApp().catch(() => {})
  }
  link?.close()
  site?.close()
  await stopAll()
  for (const file of entries(desktop)) if (!initial.has(file) && /^registro33(?:2[5-9]|[3-5]\d|6[0-6])(?:\.[a-z]+)?$/i.test(file)) {
    try { unlinkSync(join(desktop, file)) } catch { }
  }
}
