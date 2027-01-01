// Mexerica: "Finish going back" on the installed Desktop: a return from Pi that left one private topic
// behind, in English, Portuguese and Urdu. Only the model provider is simulated.
// On a disposable computer: node scripts/e2e/pi-installed-finish.ts --app <executable>.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { mongo } from './database.ts'
import { launch, openAgent, reload, shot, signIn } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { connect, pressMove, say } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const executable = resolve(values.app!)
const TITLE = 'Finish going back to the built-in AI?'
const DESCRIPTION =
  'The Agent is already on the built-in AI, but some of its topics stayed on Pi. This brings them back too. Your conversations stay here.'
const ACTION = 'Finish going back'
let app: Open | undefined
const { note, passed, fail, done, failed } = report(() => app)

/** The words of the screen in a language, from the dictionary the app ships. */
function words(locale: string) {
  const folder = resolve(import.meta.dirname, '../../apps/desktop/src/i18n/locales')
  const all =
    locale === 'en'
      ? {}
      : (JSON.parse(readFileSync(join(folder, `${locale}.json`), 'utf8')) as Json)

  return (english: string) => {
    // English shows "Agent" where the source text, the dictionary's key, still says "Bot".
    const key = english === 'Agent details' ? 'Bot details' : english
    const text = locale === 'en' ? english : (all[key] as string | undefined)

    must(text, `${locale} to have "${english}"`)

    return text!
  }
}

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const on = { MEXERICA_ENGINE_ENABLED: 'true', MEXERICA_ENGINE_PI_MOVE: 'true' }
  const server = await startServer(on)
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`

  process.env.MEXERICA_API_URL = stack.apiUrl
  app = await launch(executable, stack.email, profile())
  await signIn(app)
  const { page } = app
  const runtimes = async () =>
    ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]

  await connect(page, stack.teamId, ai.baseUrl, KEY)
  const engine = await until(
    'the built-in AI to be online',
    async () =>
      (await runtimes()).find((r) => r.provider === 'mexerica-engine' && r.local?.signedIn),
    3 * 60_000,
  )
  const made = await as('POST', `/agent/bots?${team}`, {
    title: 'Old Agent',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const id = String((made.body as Json).sessionId)
  const agent = await agentOn(stack, engine.id, { id })

  await agent.fullAccess(false)
  await reload(page)
  await openAgent(page, 'Old Agent')
  await say(page, agent, 1, { long: false })

  const topics: string[] = []

  for (const name of ['first', 'second']) {
    const topic = await as('POST', `/agent/conversations/${id}/topics`, { teamId: stack.teamId })

    must(topic.status === 201, `the ${name} topic to be made, got ${topic.text}`)
    topics.push(String((topic.body as Json).sessionId))
  }
  const runtimeOf = async (sessionId: string) =>
    String(((await as('GET', `/agent/conversations/${sessionId}?${team}`)).body as Json).runtimeId)
  const where = async () => Promise.all([id, ...topics].map(runtimeOf))
  const piId = async () =>
    String((await runtimes()).find((r) => r.provider === 'pi' && r.local?.online)?.id)
  const allOn = async (runtimeId: string) => (await where()).every((at) => at === runtimeId)

  // The screen asks once what it may offer: ask when Pi is already there.
  await until('Pi to be online', async () => (await piId()) !== 'undefined', 3 * 60_000)
  await reload(page)
  await openAgent(page, 'Old Agent')
  await pressMove(page, 'Switch to Pi')
  await until('the Agent and its topics on Pi', async () => allOn(await piId()), 3 * 60_000)
  const pi = await piId()

  passed('the Agent takes its two topics to Pi')
  await say(page, agent, 2, { long: false })

  // The topic as it is on Pi, written back after the return: what a write that failed leaves.
  mongo(
    stack,
    `await db.collection('agent_conversations')
       .aggregate([{ $match: { sessionId: args } }, { $out: 'e2e_topic_before' }]).toArray()`,
    topics[0],
  )
  await pressMove(page, 'Go back to the built-in AI')
  await until('all back on the built-in AI', () => allOn(String(engine.id)))
  const restored = mongo(
    stack,
    `const saved = await db.collection('e2e_topic_before').findOne({ sessionId: args })
     return (await db.collection('agent_conversations').replaceOne({ _id: saved._id }, saved)).modifiedCount`,
    topics[0],
  )

  must(restored === 1, `the topic to be written back, got ${String(restored)}`)
  const left = await where()

  must(
    left[0] === engine.id && left[1] === pi && left[2] === engine.id,
    `only the first topic left on Pi, got ${left.join()}`,
  )
  passed('the return left one topic on Pi, the Agent and the other topic on the built-in AI')

  /** The button and its dialog in one language, seen and left unconfirmed. */
  const offered = async (locale: string, name = locale) => {
    const t = words(locale)

    await page.evaluate((value) => localStorage.setItem('nuphos.locale', value), locale)
    const button = page.getByRole('button', { name: t(ACTION), exact: true })

    // The screen asks once what it may offer; after a restart the computer reports back later.
    await until(
      `"${t(ACTION)}" to be offered`,
      async () => {
        await reload(page)
        await page.getByRole('tab', { name: new RegExp(`^${t('Conversations')}`, 'u') }).click()
        await page.locator('[data-sidebar-row]').filter({ hasText: 'Old Agent' }).first().click()
        const details = page.getByRole('button', { name: t('Agent details'), exact: true }).first()

        await details.waitFor()
        if ((await details.getAttribute('aria-expanded')) !== 'true') await details.click()
        await button.click({ trial: true, timeout: 15_000 })

        return true
      },
      3 * 60_000,
    )
    await button.scrollIntoViewIfNeeded()
    await shot(page, `finish-button-${name}`)
    await button.click()
    const dialog = page.getByRole('alertdialog')

    await dialog.getByText(t(TITLE), { exact: true }).waitFor()
    await dialog.getByText(t(DESCRIPTION), { exact: true }).waitFor()
    await dialog.getByRole('button', { name: t(ACTION), exact: true }).waitFor()
    // Past the opening animation.
    await page.waitForTimeout(600)
    await shot(page, `finish-dialog-${name}`)
    const direction = await page.evaluate(() => getComputedStyle(document.body).direction)

    must(direction === (locale === 'ur' ? 'rtl' : 'ltr'), `${locale} direction, got ${direction}`)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    passed(`${name}: "${t(ACTION)}" and its dialog, with the words of the app`)
  }

  await offered('pt-BR')
  await offered('ur')
  await server.restart({ ...on, MEXERICA_ENGINE_PI_MOVE: 'false' })
  await offered('en', 'switch-off')
  await server.restart(on)
  await offered('en')

  await pressMove(page, ACTION)
  await until('all on the built-in AI', () => allOn(String(engine.id)))
  await page.getByRole('button', { name: 'Switch to Pi', exact: true }).waitFor()
  await shot(page, 'finished')
  must(
    !(await page.getByRole('button', { name: ACTION, exact: true }).isVisible()),
    'nothing left to finish',
  )
  passed('confirmed: Agent and topics on the built-in AI, and Pi is offered again')
  await say(page, agent, 3, { long: false })
  passed('the Agent answers afterwards')
  note(`${failed() ? 'SOME FAILED, passed' : 'ALL PASSED:'} ${String(done.length)} steps`)
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
process.exit(failed() ? 1 : 0)
