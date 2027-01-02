// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Gives the requests to the app on a disposable Mac and checks what is left there. See README.md.
import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { fromScratch, signIn } from '../desktop-sign-in.ts'
import { artifacts, freePorts, stopAll, until } from '../processes.ts'
import { startStack } from '../stack.ts'

import { put } from './agent.mjs'
import { appDevice, isOpen, openBar, openRemote, stateOf, type } from './app.mjs'
import { cases, empty, modelComparisonCases } from './cases.mjs'
import { clickProof } from './click-proof.mjs'
import { copyLineCases } from './copy-line-cases.mjs'
import { alerts, connect, look, reset } from './mac.mjs'
import { passed, score, table } from './score.mjs'
import { PORT, startSites } from './sites.mjs'

const { values: flags } = parseArgs({
  options: {
    mac: { type: 'string' },
    app: { type: 'string', default: '/Applications/Mexerica.app' },
    rounds: { type: 'string', default: '1,2,3' },
    only: { type: 'string' },
    'model-comparison': { type: 'boolean', default: false },
    'copy-line-proof': { type: 'boolean', default: false },
    'edit-line-proof': { type: 'boolean', default: false },
    reverse: { type: 'boolean', default: false },
    clicks: { type: 'boolean', default: false },
    minutes: { type: 'string', default: '600' },
  },
})

if (!flags.mac || !process.env.E2E_ARTIFACTS) throw new Error('--mac <ssh alias> and E2E_ARTIFACTS')
const requests = join(artifacts, 'requests')
const attemptsLog = join(artifacts, 'attempts.jsonl')
const stopAt = Date.now() + Number(flags.minutes) * 60_000
const rounds = flags.rounds.split(',').map(Number)
const editCases = modelComparisonCases.filter(({ id }) =>
  ['text-edit', 'compare-edit-second-line'].includes(id),
)
const editRepeats = Array.from({ length: 5 }, (_, repeat) =>
  editCases.map((one) => ({ ...one, id: `${one.id}-repeat-${repeat + 1}` })),
).flat()
if (
  ['copy-line-proof', 'edit-line-proof', 'model-comparison'].filter((key) => flags[key]).length > 1
)
  throw new Error('Choose a single suite')
const suite = flags['edit-line-proof']
  ? editRepeats
  : flags['copy-line-proof']
    ? copyLineCases
    : flags['model-comparison']
      ? modelComparisonCases
      : cases
const requested = flags.only?.split(',')
const chosen = suite.filter(({ id }) => !requested || requested.includes(id))

if (requested?.some((id) => !chosen.some((one) => one.id === id)))
  throw new Error('--only included a request that is not in the suite')
if (flags.reverse) chosen.reverse()
const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)
const attempts = []
/** Read before the first request of a round, so that learning the tool is not in its time. */
const warmUp = {
  id: 'warm-up',
  make: () => ({}),
  ask: () => 'Que app está na frente agora? Só olha, não mexe em nada.',
  check: () => [],
}

mkdirSync(requests, { recursive: true })
const mac = connect(flags.mac)
const closers = []

const eventsOf = (folder) => {
  const path = join(folder, 'events.jsonl')

  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').map(JSON.parse) : []
}

async function attempt({ page, panel, site, device }, one, round) {
  const values = one.make(round)
  const key = `${String(round)}-${one.id}`
  const folder = join(requests, key)
  const start = {
    files: one.files?.(values),
    folders: one.folders?.(values),
    notes: one.notes?.(values),
  }
  const notes = one.id.includes('note')

  if (!(await isOpen(page))) throw new Error(`Skyberga is ${await stateOf(page)}`)
  if (alerts(mac)) throw new Error('An alert of macOS is open: answer it and run again')
  reset(mac, start)
  site.ledger.length = 0
  await sleep(1500)
  const before = { ...empty(), ...look(mac, { notes }) }

  put(join(requests, 'asked.json'), { key, ask: one.ask(values), device })
  const began = Date.now()

  await type(panel, one.ask(values))
  let events = []
  const over = () => events.find(({ event }) => event === 'end' || event === 'timeout')

  for (const limit = began + 300_000; !over() && Date.now() < limit; await sleep(200))
    events = eventsOf(folder)
  const ms = (over()?.at ?? Date.now()) - began

  mkdirSync(folder, { recursive: true })
  put(join(folder, 'closed.json'), {})
  await sleep(1500)
  const end = over()
  const after = {
    ...empty(),
    ...look(mac, { notes }),
    ledger: structuredClone(site.ledger),
    reply: end?.text ?? '',
  }
  const calls = events.filter(({ event }) => event === 'call')
  const steps = events
    .filter(({ event }) => event === 'result')
    .flatMap(({ steps: done, number }) => done.map((step) => ({ call: number, ...step })))
  const doubts = steps.flatMap(({ call, index, status, reason }) => {
    if (!['uncertain', 'unconfirmed'].includes(status) && reason !== 'unconfirmed') return []
    const { action, label, what } =
      calls.find(({ number }) => number === call)?.args.steps?.[index] ?? {}

    return [{ call, index, action, label, what, status, reason }]
  })

  put(join(folder, 'world.json'), { before, after, values })
  if (one === warmUp) return say(`${key}: said ${end?.outcome ?? 'none'}`)
  const line = {
    id: one.id,
    round,
    problems: [
      ...one.check({ before, after }, values),
      ...(one.outcomes && !one.outcomes.includes(end?.outcome) ? ['reply: wrong outcome'] : []),
    ],
    outcome: end?.outcome ?? 'none',
    ms,
    firstMs: (calls.find(({ args }) => args.steps?.length)?.at ?? NaN) - began || null,
    calls: calls.length,
    toolMs: events.reduce((sum, { event, ms: spent }) => sum + (event === 'result' ? spent : 0), 0),
    doubts,
    state: await stateOf(page),
  }

  attempts.push(line)
  appendFileSync(attemptsLog, `${JSON.stringify(line)}\n`)
  say(
    `${key}: ${passed(line) ? 'passed' : line.problems.join('; ')} · said ${line.outcome} · ${(ms / 1000).toFixed(1)} s · ${String(line.calls)} calls · ${String(doubts.length)} in doubt`,
  )
}

try {
  const site = await startSites()

  closers.push(site.close)
  const stack = await startStack({
    backendStub: {
      preload: resolve(import.meta.dirname, '../cli-release-stub.ts'),
      env: {
        LINEAR_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        // As in production: with the short ones of the other scenarios, a slow network ends a request.
        NUPHOS_TUNNEL_HEARTBEAT_MS: '5000',
        NUPHOS_TUNNEL_IDLE_TIMEOUT_MS: '15000',
      },
    },
  })
  const [cdpPort] = await freePorts(1)

  closers.push(mac.tunnel({ out: [new URL(stack.apiUrl).port, PORT], back: cdpPort }))
  await until('the tunnel', async () =>
    mac.run(`curl -fsS -o /dev/null ${stack.apiUrl}/health/ready && echo ok`).includes('ok'),
  )
  say('server ready, opening the app')
  const app = await openRemote({ mac, path: flags.app, stack, cdpPort })

  closers.push(() => app.browser.close().catch(() => {}))
  await signIn(app.page, stack)
  const device = await appDevice(stack)

  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  const panel = await openBar(app)

  closers.push(() => panel.close())
  say(`Skyberga open; ${String(chosen.length)} requests, rounds ${rounds.join(', ')}`)
  if (flags.clicks) {
    reset(mac)
    const ask = (text) => type(panel, text)
    const { ledger } = site

    put(
      join(artifacts, 'clicks.json'),
      await clickProof({ requests, type: ask, ledger, device, say }),
    )
  }
  for (const round of flags.clicks ? [] : rounds)
    for (const one of [warmUp, ...chosen]) {
      if (Date.now() > stopAt) break
      await attempt({ page: app.page, panel, site, device }, one, round)
    }
} catch (error) {
  say(`stopped: ${error.message}`)
  process.exitCode = 1
} finally {
  writeFileSync(join(requests, 'over'), '')
  if (attempts.length) {
    const result = score(attempts, rounds.length)

    put(join(artifacts, 'score.json'), result)
    writeFileSync(join(artifacts, 'score.md'), `${table(result)}\n`)
    console.log(table(result))
  }
  try {
    writeFileSync(join(artifacts, 'app.log'), mac.run('tail -c 400000 /tmp/app.log'))
    mac.run(`pkill -f '${flags.app}/Contents/MacOS' ; exit 0`)
  } catch (error) {
    say(error.message)
  }
  for (const close of closers.reverse()) await close()
  await stopAll()
}
process.exit()
