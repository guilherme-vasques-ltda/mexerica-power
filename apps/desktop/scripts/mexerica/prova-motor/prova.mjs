// Throwaway proof (MEP-1921): Pause, Continue and Escape on a real Mac, with the real session, pause,
// Live and guard code, the real native guard, and an executor typing real keys in a real window.
// The Live provider and the microphone are simulated.
import { execFile, execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const out = process.argv[process.argv.indexOf('--saida') + 1]
const here = (name) => fileURLToPath(new URL(name, import.meta.url))
const sh = (file, ...args) => execFileSync(file, args, { encoding: 'utf8' }).trim()
const lines = []
const log = (...parts) => {
  const line = parts.map((p) => (typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
  lines.push(line)
  console.log(line)
}
let failed = 0
const check = (ok, what) => {
  if (!ok) failed++
  log(ok ? 'ok  ' : 'FAIL', what)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (test, ms = 5000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await test()) return true
    await sleep(5)
  }
  return false
}

const root = sh('git', '-C', here('.'), 'rev-parse', '--show-toplevel')
mkdirSync(out, { recursive: true })
const load = (path) => import(pathToFileURL(join(root, 'apps/desktop/electron/main', path)))
if (!process.argv.includes('--so-importar'))
  execFileSync('git', ['sparse-checkout', 'disable'], { cwd: root, stdio: 'inherit' })
const { createSkybergaRuntime } = await load('mexerica/skyberga/runtime.ts')
const { startSkybergaInputGuard } = await load('mexerica/skyberga/input-guard.ts')
const { createWork } = await load('mexerica/skyberga/work.ts')
const { CuaInputCleanup } = await load('local-runtime/cua-input-cleanup.ts')
const { createLiveController } = await load('skyberga/live/live-controller.ts')
const { followSession } = await load('skyberga/live/live-session.ts')
if (process.argv.includes('--so-importar')) {
  console.log('imports ok')
  process.exit(0)
}

log('macOS', sh('sw_vers', '-productVersion'), 'commit', sh('git', '-C', root, 'rev-parse', 'HEAD'))
const bin = (name) => join(out, 'bin', name)
mkdirSync(join(out, 'bin'))
const native = join(root, 'apps/desktop/local-runtime')
const swift = (from, name) => sh('xcrun', 'swiftc', '-O', '-target', `${process.arch === 'arm64' ? 'arm64' : 'x86_64'}-apple-macosx14.0`, from, '-o', bin(name))
swift(join(native, 'skyberga-guard.swift'), 'skyberga-guard')
swift(join(native, 'computer-use-permission.swift'), 'cua-permission')
for (const name of ['alvo-pausa', 'digitador', 'escuta']) swift(here(name + '.swift'), name)
swift(here('escape.swift'), 'escape')
sh('cp', bin('escape'), bin('escape-teclado'))
sh('codesign', '-f', '-s', '-', '--entitlements', here('teclado.plist'), bin('escape-teclado'))

// How does this Mac label an Escape that goes through the HID system?
let escape = null
let person = null
let canMove = false
for (const [name, file, args] of [
  ['virtual keyboard', bin('escape-teclado'), ['teclado', '1']],
  ['virtual keyboard as root', 'sudo', ['-n', bin('escape'), 'teclado', '1']],
  ['event with no sender', bin('escape'), ['campo', '1']],
  ['event relabelled by a tap', bin('escape'), ['toque', '1']],
]) {
  const ear = spawn(bin('escuta'))
  let heard = ''
  ear.stdout.on('data', (d) => (heard += d))
  await until(() => /ouvindo|sem permissao/.test(heard))
  try {
    execFileSync(file, args, { encoding: 'utf8' })
  } catch (e) {
    log(name, 'failed', String(e.stderr), e.signal ?? '')
  }
  await sleep(300)
  ear.kill()
  log('escape by', name, '->', heard.trim().replaceAll('\n', ' | '))
  if (/tecla 53 pid 0 fonte 1/.test(heard)) {
    log('using', name)
    const hands = spawn(bin('escape'), ['servir', '1'], { stdio: ['pipe', 'pipe', 'inherit'] })
    hands.unref()
    const press = (what, times) =>
      new Promise((resolve) => {
        hands.stdout.once('data', (d) => resolve(Number(String(d))))
        hands.stdin.write(`${what} ${times}\n`)
      })
    escape = () => press('esc', 2)
    person = (what) => press(what, 1)
    canMove = args.at(-2) !== 'teclado'
    break
  }
}
check(escape !== null, 'an Escape the guard takes for a physical key can be pressed here')

const register = join(out, 'alvo.jsonl')
const target = spawn(bin('alvo-pausa'), [register], { stdio: 'inherit' })
const read = () =>
  existsSync(register)
    ? readFileSync(register, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
    : []
await until(() => read().some((e) => e.pronta), 15000)
const windowId = read().find((e) => e.pronta)?.janela
log('target window', windowId)
const typed = () => read().filter((e) => e.c)
const text = () => typed().map((e) => e.c).join('')

const owner = { deviceId: 'desk', conversationId: 'chat', userId: 'member' }
const surface = {
  bundleId: 'com.example.alvo', appName: 'ALVO', windowTitle: 'ALVO', windowId,
  appPid: target.pid, identity: 'alvo-1', focused: true, category: 'ordinary',
}
const bounds = { x: 0, y: 0, width: 10, height: 10 }
let word = ''
let spawned = 0
const guards = []
const runtime = createSkybergaRuntime({
  enabled: () => true,
  connected: () => true,
  grantAllowed: () => true,
  surface: () => surface,
  browserAllowed: () => false,
  hadSurfaceRead: () => false,
  consumeExecApproval: () => false,
  startMode: () => 'act',
  inputCleanup: new CuaInputCleanup(),
  releaseInputOnInterrupt: () =>
    new Promise((resolve, reject) =>
      execFile(bin('cua-permission'), ['--release-input'], { timeout: 1500 }, (e) => (e ? reject(e) : resolve())),
    ),
  launchGuard: (options) => {
    const guard = startSkybergaInputGuard(bin('skyberga-guard'), bin('cua-permission'), options)
    guards.push(guard)
    return guard
  },
  observe: async (intent) => ({
    intent: { ...intent, target: { ...intent.target, snapshotId: intent.target.snapshotId + '-fresh' } },
    identity: surface.identity,
    geometryExpiresAt: performance.now() + 1000,
    elementToken: 'token-' + Math.random(),
    redactedSummary: 'Type in ALVO',
    lock: null,
  }),
  prepareDispatch: async () => {
    const tag = 7000 + ++spawned
    const child = spawn(bin('digitador'), [word, '25', String(tag)], { stdio: ['pipe', 'pipe', 'inherit'] })
    child.stdin.on('error', () => {})
    return {
      child,
      eventTag: tag,
      send: () =>
        new Promise((resolve) => {
          child.stdout.once('data', () => resolve('verified'))
          child.once('exit', () => resolve('unknown'))
          child.stdin.write('vai\n')
        }),
      discard: () => child.kill('SIGKILL'),
    }
  },
  capturePointing: async () => null,
  confirmCrop: () => {},
})
const { controller } = runtime
const live = createLiveController({
  grant: () => controller.grant(),
  consent: () => true,
  blocked: () => null,
  connect: async () => ({ audio: () => true, frame: () => true, mute() {}, interrupt() {}, close() {} }),
  openAudio: async () => ({ play: () => true, async interrupt() {}, mute() {}, close() {} }),
  capture: async () => null,
  tool: async () => ({ ok: true }),
  cancelTools() {},
})
const work = createWork(controller)
let state = null
controller.subscribe((s) => (state = s))
controller.subscribe(followSession(live))
const healthy = await until(() => guards[0]?.health().tapActive, 10000)
check(healthy, 'the real guard sees the keyboard')
if (!healthy) log('guard', guards[0]?.health() ?? null)
log('start', (await controller.command(owner, { type: 'start', conversationId: owner.conversationId })).ok)
const scope = () => {
  const g = controller.grant()
  return { sessionId: g.sessionId, generation: g.generation }
}
const config = { provider: 'gemini_live', credentialSource: 'byok', voiceEnabled: true, videoEnabled: true, maxFps: 1 }
check((await live.command({ type: 'startLive', ...scope(), config })).ok, 'Live is on the air (simulated provider)')

const want = []
let running = true
let cuts = 0
const stop = new AbortController()
/** Work in several steps: one word per step. After a pause it reads the window and types what is missing. */
const job = (async () => {
  let grant = controller.grant()
  for (let i = 1; running; i++) {
    const whole = `[${String(i).padStart(3, '0')}abcdef]`
    want.push(whole)
    let done = false
    while (!done) {
      const go = await work.checkpoint(grant, stop.signal)
      if (!go) return
      grant = go.grant
      await sleep(30)
      const missing = want.join('').slice(text().length)
      if (!missing) break
      word = missing
      const result = await runtime.submit(
        {
          requestId: `r-${i}-${spawned}-${Date.now()}`,
          grant,
          target: {
            appName: 'ALVO', redactedWindowTitle: null, displayId: 'display', windowId, appPid: target.pid,
            scale: 2, bounds, snapshotId: 'ax',
            semantic: { role: 'AXButton', redactedLabel: 'Add', hierarchy: [], relativeBounds: bounds },
          },
          browser: null,
          action: 'click',
          args: { button: 'left' },
        },
        'turn',
      )
      done = result.status === 'completed'
      if (!done) {
        if (result.uncertainExecution) cuts++
        if (result.error && result.error !== 'cancelled') log('step', result.status, result.error)
        await sleep(20)
      }
    }
  }
})()
job.catch((e) => check(false, 'the work broke: ' + String(e?.stack ?? e)))

let whole = true
/** Says in which part a character went missing or came twice. */
function intact(part) {
  const a = text()
  const b = want.join('')
  if (!whole || b.startsWith(a)) return whole && log('text whole so far, after', part, a.length)
  whole = false
  let at = 0
  while (a[at] === b[at]) at++
  const t = typed()
  log('TEXT BROKE during', part, 'at', at, a.slice(at - 12, at + 12), '| wanted', b.slice(at - 12, at + 12))
  log('keys around it', t.slice(at - 4, at + 5).map((e) => `${e.c}@${Math.round(e.t - t[at].t)}`))
}
const late = { pause: [], escape: [] }
const back = { pause: [], escape: [] }
async function round(kind, i) {
  const before = text().length
  if (!(await until(() => text().length > before + 3))) return check(false, `${kind} ${i}: nothing is being typed`)
  await sleep(Math.random() * 300)
  let from
  if (kind === 'pause') {
    from = Date.now()
    work.pause()
  } else from = await escape()
  const stopped = await until(() => state.state === 'paused_human', 1000)
  check(stopped && state.pauseReason === (kind === 'pause' ? 'manual' : 'escape'), `${kind} ${i}: paused (${state.pauseReason ?? state.state})`)
  const b = live.snapshot()?.broadcast
  if (!(b?.state === 'live_paused' && b.comesBack === 'both')) check(false, `${kind} ${i}: Live off the air, card says both come back: ${JSON.stringify(b)}`)
  await sleep(1200)
  const last = typed().at(-1)?.t ?? 0
  late[kind].push(Math.max(0, Math.round(last - from)))
  const size = text().length
  const t = Date.now()
  const ok = await work.resume()
  if (!ok) return check(false, `${kind} ${i}: Continue answered no: ${JSON.stringify(state)}`)
  if (!(await until(() => text().length > size, 4000))) return check(false, `${kind} ${i}: no typing after Continue`)
  back[kind].push(Date.now() - t)
  if (!(await until(() => live.snapshot()?.broadcast.active, 1000))) check(false, `${kind} ${i}: Live did not come back`)
}
for (let i = 1; i <= 20; i++) (await round('pause', i), intact('pause ' + i))
if (escape) for (let i = 1; i <= 20; i++) (await round('escape', i), intact('escape ' + i))
// The person types in the very window, or only moves the mouse: nothing pauses, and Live stays on.
const shared = { cut: [], again: [] }
if (person) {
  let pauses = 0
  controller.subscribe((s) => {
    if (running && s.state === 'paused_human') pauses++, log('paused by', s.pauseReason)
  })
  const cutsAtStart = cuts
  let keys = 0
  for (let i = 1; i <= 15; i++) {
    const before = text().length
    if (!(await until(() => text().length > before + 3))) { check(false, `key ${i}: nothing is being typed`); break }
    await sleep(Math.random() * 200)
    const from = await person('z')
    keys++
    await sleep(700)
    // He may go on after one quiet second, so only what came before that counts as late.
    const last = typed().filter((e) => e.t < from + 900).at(-1)?.t ?? 0
    shared.cut.push(Math.max(0, Math.round(last - from)))
    const size = text().length
    if (!(await until(() => text().length > size, 5000))) { check(false, `key ${i}: he did not go on by himself`); break }
    shared.again.push(Date.now() - Math.round(from))
    intact('key ' + i)
  }
  const mine = read().filter((e) => e.k === 6).length
  check(mine === keys, `the person's own keys all reached the window (${mine} of ${keys})`)
  log('steps cut in the middle by those keys:', cuts - cutsAtStart)
  check(cuts > cutsAtStart, 'at least one key landed in the middle of a step')
  if (canMove) {
    const before = cuts
    for (let i = 0; i < 10; i++) { await person('mover'); await sleep(60) }
    intact('mouse')
    check(cuts === before, 'moving the mouse cuts nothing')
  } else log('moving the mouse was not tried: this keyboard has no mouse')
  check(pauses === 0, `nothing paused while the person typed and moved the mouse (${pauses})`)
  check(live.snapshot()?.broadcast.active === true, 'Live stayed on the air')
  log('last key after the person typed, ms:', shared.cut, 'going on by himself, ms:', shared.again)
  check(Math.max(...shared.cut) <= 300, `key in the same window: worst ${Math.max(...shared.cut)} ms`)
}
running = false
await Promise.race([job, sleep(8000)])
await sleep(300)

for (const kind of ['pause', 'escape']) {
  if (!late[kind].length) continue
  log(kind, 'last key after it, ms:', late[kind], 'typing again after Continue, ms:', back[kind])
  check(Math.max(...late[kind]) <= 300, `${kind}: no key after 300 ms (worst ${Math.max(...late[kind])} ms, ${late[kind].length} rounds)`)
}
check(text() === want.join(''), `the text is whole, nothing lost or typed twice (${want.length} steps, ${text().length} characters, ${cuts} steps cut in the middle)`)
if (text() !== want.join('')) {
  const a = text()
  const b = want.join('')
  let at = 0
  while (a[at] === b[at]) at++
  log('first difference at', at, a.slice(Math.max(0, at - 20), at + 30), '| wanted', b.slice(Math.max(0, at - 20), at + 30))
}

// A newer Pause wins over a Continue still waiting.
work.pause()
const waiting = work.resume()
work.pause()
check((await waiting) === false && work.paused(), 'a newer Pause wins over a waiting Continue')
work.stop()
const end = text().length
await sleep(500)
check(text().length === end && live.snapshot() === null, 'Stop ends the work and Live')
stop.abort()
work.dispose()
live.dispose()
runtime.dispose()
target.kill()
writeFileSync(join(out, 'pausa.txt'), lines.join('\n'))
log(failed ? `${failed} checks failed` : 'ALL PASSED')
process.exit(failed ? 1 : 0)
