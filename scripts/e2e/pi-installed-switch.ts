// Mexerica: the server's switch for Pi on the installed Desktop, in every position and with an older
// server, for an ordinary account and one open conversation. Only the model provider is simulated.
// On a disposable computer: node scripts/e2e/pi-installed-switch.ts --app <executable> --old <backend>.
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { launch, openAgent, reload, shot, signIn } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { checkScreen, connect, pressMove, say } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { chooseOther, keepWaiting, onlyOnPi, openHeld } from './pi-installed-held.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { PiConnections } from '../../apps/desktop/shared/mexerica/pi-connections.ts'
import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' }, old: { type: 'string' } } })
const executable = resolve(values.app!)
const old = resolve(values.old!)
// Longer than the time between two pings, which is when the app hears the switch.
const HEARD_MS = 20_000
let app: Open | undefined
const { note, passed, fail, done, failed } = report(() => app)

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const env = { MEXERICA_ENGINE_ENABLED: 'true' }
  const server = await startServer({ ...env, MEXERICA_PI: 'off' })
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`

  await server.restart(env, old)
  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(executable, stack.email, profile())
  await signIn(app)
  const { page, email } = app
  const runtimes = async () =>
    ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]
  const online = async (provider: string) =>
    (await runtimes()).find((r) => r.provider === provider && r.local?.online)
  const piConnections = () =>
    page.evaluate(() =>
      (
        window as unknown as { api: { piConnections: () => Promise<PiConnections> } }
      ).api.piConnections(),
    )

  await connect(page, stack.teamId, ai.baseUrl, KEY)
  const engine = await until(
    'the built-in AI to be online',
    async () => {
      const row = await online('mexerica-engine')

      return row?.local?.signedIn ? row : undefined
    },
    3 * 60_000,
  )
  const made = await as('POST', `/agent/bots?${team}`, {
    title: 'Shop Agent',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const agent = await agentOn(stack, String(engine.id), {
    id: String((made.body as Json).sessionId),
  })

  await agent.fullAccess(false)
  const sent: number[] = []
  const talk = async () => {
    sent.push(sent.length + 1)
    await say(page, agent, sent.length, { long: false })
  }
  const where = async () => String((await agent.read()).runtimeId)
  const position = async (next: Record<string, string>, folder?: string) => {
    await server.restart({ ...env, ...next }, folder)
    await until(
      'the computer to be back',
      async () => Boolean(await online('mexerica-engine')),
      3 * 60_000,
    )
  }
  /** The screen as it is, kept as a picture, with Pi nowhere in its words. */
  const clean = async (name: string, screen: string) => {
    await shot(page, `${name}-${screen}`)
    const words = await page.evaluate(() => document.body.innerText)

    must(!/\bPi\b/u.test(words), `${name}: no Pi on the screen "${screen}", got ${words}`)
  }
  /** What a person without Pi finds: no Pi in the settings or on the Agent, and no way to it. */
  const without = async (name: string) => {
    await sleep(HEARD_MS)
    must(!(await online('pi')), `${name}: no Pi on the computer`)
    const { runtimeId, connections } = await piConnections()

    must(runtimeId === null && !connections.length, `${name}: no key to go to Pi`)
    const unasked = await as('POST', `/agent/bots?${team}`, { title: 'Unasked' })
    const id = String((unasked.body as Json).sessionId)
    const { agentRuntime } = (await as('GET', `/agent/conversations/${id}?${team}`)).body as Json

    must(agentRuntime !== 'pi', `${name}: no new Agent on Pi, got ${String(agentRuntime)}`)
    await as('DELETE', `/agent/conversations/${id}?${team}`)
    await reload(page)
    await page.getByRole('tab', { name: /^Conversations/ }).click()
    await page.getByRole('button', { name: 'New', exact: true }).click()
    await page.getByRole('menuitem', { name: 'New Agent', exact: true }).click()
    await page.getByRole('dialog').first().waitFor()
    await sleep(1500)
    await clean(name, 'new-agent')
    await page.keyboard.press('Escape')
    await page.getByRole('button', { name: email, exact: true }).click()
    await page.getByRole('menuitem', { name: /^Settings/ }).click()
    await page.getByRole('searchbox', { name: 'Search settings' }).fill('AI for Agents')
    await page.keyboard.press('Enter')
    await page.getByText('Your connections').first().waitFor({ timeout: 90_000 })
    await sleep(1500)
    await clean(name, 'settings')
    await page.getByRole('button', { name: 'Back to app' }).click()
    await openAgent(page, 'Shop Agent')
    const details = page.getByRole('button', { name: 'Agent details', exact: true }).first()

    if ((await details.getAttribute('aria-expanded')) !== 'true') await details.click()
    await sleep(3000)
    await clean(name, 'agent')
    await page
      .getByRole('button', { name: /^(Model settings|Select model)/ })
      .first()
      .click()
    await sleep(1500)
    await clean(name, 'models')
    await page.keyboard.press('Escape')
    await talk()
    must((await where()) === engine.id, `${name}: the Agent on the built-in AI`)
    passed(`${name}: no Pi on any screen, no key to it, no Agent on it, and the Agent answers`)
  }

  await reload(page)
  await page.getByRole('button', { name: email, exact: true }).click()
  await page.getByRole('menuitem', { name: 'Help', exact: true }).click()
  await page.getByRole('menuitem', { name: "What's new" }).click()
  await page.getByRole('dialog').first().waitFor()
  await sleep(1500)
  await shot(page, 'news')
  const news = await page.evaluate(() => document.body.innerText)

  // The other lines on Pi are for whoever installed it.
  must(
    !/Pi now comes with|now works on Pi|now makes images/u.test(news),
    `no news of the Pi in the app, got ${news}`,
  )
  passed('the news do not offer the Pi in the app')
  await page.keyboard.press('Escape')
  await openAgent(page, 'Shop Agent')
  await without('older-server')
  await position({ MEXERICA_PI: 'off' })
  await without('nobody')
  await position({ MEXERICA_PI: 'teams', MEXERICA_PI_TEAMS: 'another-team' })
  await without('another-team')

  await position({ MEXERICA_PI: 'teams', MEXERICA_PI_TEAMS: stack.teamId })
  const pi = await until('Pi on the computer', () => online('pi'), 3 * 60_000)

  await until('a key to go to Pi', async () => (await piConnections()).runtimeId === pi.id)
  passed('this team on the list: Pi is there, with the app still open')
  // The screen asks once what it may offer.
  await reload(page)
  await openAgent(page, 'Shop Agent')
  await pressMove(page, 'Switch to Pi')
  await until('the Agent on Pi', async () => (await where()) === pi.id, 3 * 60_000)
  await talk()
  await shot(page, 'on-pi')
  passed('the Agent moves to Pi and answers')

  await position({ MEXERICA_PI: 'everyone' })
  await sleep(HEARD_MS)
  await talk()
  must((await where()) === pi.id, 'the Agent to stay on Pi with everyone')
  passed('everyone: the open conversation goes on')

  const held = await onlyOnPi(stack, as, String(pi.id), ai.baseUrl)

  await openHeld(page, held)
  await say(page, held.agent, 51, { long: false })
  await openAgent(page, 'Shop Agent')
  passed('an Agent made on Pi, on a model only Pi has, answers')

  await position({ MEXERICA_PI: 'off' })
  await until('the Agent back by itself', async () => (await where()) === engine.id, 2 * 60_000)
  await until('no key to go to Pi', async () => (await piConnections()).runtimeId === null)
  await page.getByText('Built-in AI — included and tested').first().waitFor({ timeout: 30_000 })
  await clean('nobody-again', 'agent')
  await talk()
  passed(
    'nobody again: the Agent is back by itself, the open screen says so and the conversation goes on',
  )

  await keepWaiting(page, held, 52, ai.requests)
  passed('a model only Pi has: the message waits, the screen says why and nothing was chosen')
  await chooseOther(page, held, 52)
  must(
    String((await held.agent.read()).runtimeId) === engine.id,
    'the Agent on the built-in AI its owner chose',
  )
  await say(page, held.agent, 53, { long: false })
  passed(`the owner chose another: ${await checkScreen(page, [51, 52, 53], [51, 52, 53])}`)
  await openAgent(page, 'Shop Agent')

  await position({}, old)
  await until('no key to go to Pi', async () => (await piConnections()).runtimeId === null)
  await talk()
  must((await where()) === engine.id, 'the Agent on the built-in AI with the older server')
  passed('the older server again: the conversation goes on')
  passed(`on screen: ${await checkScreen(page, sent, sent)}`)
  note(`${failed() ? 'SOME FAILED, passed' : 'ALL PASSED:'} ${String(done.length)} steps`)
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
process.exit(failed() ? 1 : 0)
