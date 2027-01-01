// Mexerica: the cost the installed Desktop shows. A key whose model has a list price, one turn of
// known usage on Pi, and the usage screen in Settings against the price table. No real provider.
// On a disposable computer: node scripts/e2e/pi-installed-cost.ts --app <executable>.
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { providerCostUsd } from '../../apps/backend/src/lib/agent/model-pricing.ts'

import { must } from './binding-access-scenarios.ts'
import { launch, openAgent, reload, shot, signIn, windows } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { connect, pressMove, say } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { startServer } from './pi-installed-server.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { openFromSearch } from './ui.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const MODEL = 'claude-haiku-4-5'
/** Prompt, cached and output tokens of each of the two requests of the turn. */
const USAGE: [number, number, number] = [400_000, 200_000, 40_000]
const cost = providerCostUsd({
  modelId: MODEL,
  inputTokens: USAGE[0] * 2,
  cachedInputTokens: USAGE[1] * 2,
  outputTokens: USAGE[2] * 2,
})!
const EXPECTED = `About $${cost.toFixed(2)} at list prices`
let app: Open | undefined
const { note, passed, fail, failed } = report(() => app)

try {
  note(`System: ${process.platform} ${process.arch}`)
  const server = await startServer({
    MEXERICA_ENGINE_ENABLED: 'true',
    MEXERICA_ENGINE_PI_MOVE: 'true',
  })
  const ai = await startMoveAi([MODEL])
  const { stack, as } = server

  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(resolve(values.app!), stack.email, profile())
  await signIn(app)
  const { page } = app
  const runtimes = async () =>
    ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]

  await connect(page, stack.teamId, ai.baseUrl, KEY, [MODEL])
  const engine = await until(
    'the built-in AI to be online',
    async () =>
      (await runtimes()).find((r) => r.provider === 'mexerica-engine' && r.local?.signedIn),
    3 * 60_000,
  )
  const made = await as('POST', `/agent/bots?teamId=${stack.teamId}`, {
    title: 'Priced Agent',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const agent = await agentOn(stack, engine.id, { id: String((made.body as Json).sessionId) })

  await agent.fullAccess(false)
  await reload(page)
  await openAgent(page, 'Priced Agent')
  await pressMove(page, 'Switch to Pi')
  await until(
    'the Agent on Pi',
    async () => (await agent.read()).runtimeId !== engine.id,
    3 * 60_000,
  )
  const from = ai.requests.length

  await say(page, agent, 1, { long: false, usage: USAGE })
  const turn = ai.requests.slice(from)
  const models = [...new Set(turn.map((request) => request.model))].join()

  note(`the turn on Pi: ${String(turn.length)} requests, model ${models}`)
  must(turn.length === 2 && models === MODEL, 'two requests of the turn, on the priced model')
  await openFromSearch(page, 'Settings')
  await page.getByText('Computers', { exact: true }).filter({ visible: true }).first().click()
  await page.getByText('Computers & AI', { exact: true }).click()
  const line = page.getByText(/About .* at list prices/u).first()

  await line.waitFor({ timeout: 60_000 })
  await line.scrollIntoViewIfNeeded()
  await shot(page, 'usage-screen')
  const shown = (await line.innerText()).split('\n')[0]!

  note(`usage screen: "${shown}"; by the price table: "${EXPECTED}"`)
  must(shown.startsWith(EXPECTED), 'the cost shown to be the list price')
  passed('the usage screen shows the cost of a known usage on Pi at list prices')
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  if (windows)
    for (const name of ['mongod.exe', 'rustfs.exe', 'bun.exe'])
      try {
        execFileSync('taskkill', ['/F', '/T', '/IM', name], { stdio: 'ignore' })
      } catch {
        // None of that name is left.
      }
}
process.exit(failed() ? 1 : 0)
