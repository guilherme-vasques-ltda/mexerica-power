// Mexerica: what a long conversation keeps when its Agent changes AI, and what a tool test says when
// it proves nothing, on the installed Desktop. Only the model provider is simulated.
// On a disposable computer: node scripts/e2e/continuity-installed.ts --app <executable>.
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { dispatched, steps } from './mexerica-ai-steps.ts'
import { launch, openAgent, post, reload, shot, quit, signIn, type } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { connect, number, offers, pressMove } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Agent, Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'
import type { Page } from 'playwright-core'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const executable = resolve(values.app!)
const FILLER = 'the quick tangerine goes to the market and back again. '.repeat(18)
const GOAL = 'OBJECTIVE-TANGERINE my goal here is the quarterly harvest report.'
let app: Open | undefined
const { note, fail, check, failed } = report(() => app)

async function approve(page: Page) {
  const press = page
    .locator('[data-decision-card]')
    .filter({ visible: true })
    .getByRole('button', { name: 'Approve once', exact: true })
    .first()

  if (!(await press.isVisible())) return
  await new Promise((done) => setTimeout(done, 1200))
  await press.click()
  await press.waitFor({ state: 'hidden' })
}

let sent = 0

async function say(page: Page, agent: Agent, prefix: string, before: Step[] = [], long = false) {
  const n = number(++sent)
  const reply = `REPLY-${n}`
  const list = [...before, post(reply), { text: 'ok' }]
  const text = steps(`MSG-${n} ${prefix} ${long ? FILLER : ''}`, list).replace(
    `"text":"${reply}"`,
    `"text":"R\\u0045PLY-${n}"`,
  )

  await type(page, text)
  await until(
    `${reply} to show`,
    async () => {
      await approve(page)

      return page.getByText(reply, { exact: true }).first().isVisible()
    },
    2 * 60_000,
  )
  await agent.idle()
}

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const server = await startServer({
    MEXERICA_ENGINE_ENABLED: 'true',
    MEXERICA_ENGINE_PI_MOVE: 'true',
    // The Drive, with its documents on this server's own disk.
    MEXERICA_BOT_STORAGE: 'true',
    MEXERICA_BOT_STORAGE_SHARED: 'true',
    MEXERICA_BOT_STORAGE_DIR: join(artifacts, 'storage', 'drive'),
    MEXERICA_DRIVE_SERVER_DISK: 'true',
  })
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`

  process.env.MEXERICA_API_URL = stack.apiUrl
  const root = profile()

  app = await launch(executable, stack.email, root)
  await signIn(app)
  let { page } = app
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

  await reload(page)
  const newAgent = async (title: string) => {
    const made = await as('POST', `/agent/bots?${team}`, {
      title,
      runtimeId: engine.id,
      agentRuntime: 'mexerica-engine',
    })

    must(made.status === 201, `the Agent to be made, got ${made.text}`)
    const agent = await agentOn(stack, engine.id, {
      id: String((made.body as Json).sessionId),
    })

    await agent.fullAccess(false)
    await reload(page)
    await openAgent(page, title)

    return agent
  }
  const runtimeOf = async (agent: Agent) => String((await agent.read()).runtimeId)
  const pi = async () => (await runtimes()).find((r) => r.provider === 'pi' && r.local?.online)
  const move = async (agent: Agent, toPi: boolean) => {
    await pressMove(page, toPi ? 'Switch to Pi' : 'Go back to the built-in AI')
    await until(
      'the Agent to move',
      async () => (await runtimeOf(agent)) === (toPi ? String((await pi())?.id) : engine.id),
      3 * 60_000,
    )
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
  }
  /** The text of the first request the AI got for the next message, after a move. */
  const afterMove = async (agent: Agent) => {
    const from = ai.requests.length

    await say(page, agent, 'carry on')

    return JSON.stringify(ai.requests[from]!.messages)
  }
  const document = (title: string) =>
    dispatched('bot_documents_create', { title, content: `${title} draft` })

  const agent = await newAgent('Continuity Agent')
  /** The window loaded again and the conversation opened from what the server keeps. */
  const reopen = async () => {
    await reload(page)
    await openAgent(page, 'Continuity Agent')
  }
  const saved = async () =>
    ((await agent.read()).messages as Json[])
      .flatMap((m) => m.parts as Json[])
      .filter((p) => String(p.toolName ?? p.type).includes('bot_documents_'))
      .map((p) => (p.output as { document?: { id: string; version: number } })?.document)
  /** A reply so long that what came before it leaves the recent turns. */
  const followUp = async (round: number) => {
    const n = number(++sent)
    const reply = `REPLY-${n}`
    const text = steps(`MSG-${n} how long will it take, round ${String(round)}?`, [
      post(reply),
      { text: FILLER.repeat(17) },
    ]).replace(`"text":"${reply}"`, `"text":"R\\u0045PLY-${n}"`)

    await type(page, text)
    await until(
      `${reply} to show`,
      async () => {
        await approve(page)

        return page.getByText(reply, { exact: true }).first().isVisible()
      },
      2 * 60_000,
    )
    await agent.idle()
  }

  await say(page, agent, GOAL)
  let onPi = false

  for (let i = 0; i < 8; i++) await say(page, agent, 'keep going', [], true)

  const long: boolean[] = []
  const file: boolean[] = []
  let expected = { id: '', version: 0 }

  for (let round = 1; round <= 10; round++) {
    // The built-in AI only has the chat's own actions: files are saved while on Pi.
    if (!onPi && round === 1) {
      await move(agent, true)
      onPi = true
    }
    if (onPi) {
      // Two new files, then the older of the two is changed: the last save is not the newest file.
      await say(page, agent, 'save a file', [document(`Older ${String(round)}`)])
      const older = (await saved()).at(-1)!

      await say(page, agent, 'save another', [document(`Newer ${String(round)}`)])
      await say(page, agent, 'change the first of them', [
        dispatched('bot_documents_patch', {
          id: older.id,
          expectedVersion: 1,
          anchor: 'draft',
          replacement: 'final',
        }),
      ])
      expected = (await saved()).at(-1)!
      must(expected.id === older.id && expected.version === 2, 'the change to be saved')
    }
    const start = `CORRECTION-START-${String(round)}`
    const end = `CORRECTION-END-${String(round)}`
    const detail = 'use the blue cover and the short summary. '.repeat(14)

    await say(page, agent, `${start} change of plan: ${detail} Never send it. ${end}`)
    await followUp(round)
    await reopen()
    onPi = !onPi
    await move(agent, onPi)
    const request = await afterMove(agent)
    const line = /Last saved Drive document: ([0-9a-f-]{36}) \(version (\d+)\)/u.exec(request)

    long.push(request.includes(start) && request.includes(end))
    file.push(!!line && line[1] === expected.id && line[2] === String(expected.version))
    note(
      `round ${String(round)} to ${onPi ? 'Pi' : 'built-in'}: correction ${long.at(-1) ? 'whole' : `NO (start ${String(request.includes(start))}, end ${String(request.includes(end))})`}; file ${file.at(-1) ? 'yes' : `NO (${line?.[0] ?? 'no line'}; expected ${expected.id} ${String(expected.version)})`}; ${String(request.length)} characters`,
    )
    if (round === 1) await shot(page, 'after-reopen')
  }
  const count = (list: boolean[]) => list.filter(Boolean).length

  await quit(app, executable)
  app = await launch(executable, stack.email, root)
  page = app.page
  await openAgent(page, 'Continuity Agent')
  const way = onPi ? 'Go back to the built-in AI' : 'Switch to Pi'

  await page.getByRole('button', { name: 'Agent details', exact: true }).first().click()
  note(`after quitting and opening the app, "${way}" offered: ${String(await offers(page, way))}`)
  await shot(page, 'after-app-restart')
  await check('a long correction stays whole after changing AI, 10 of 10', async () =>
    must(count(long) === 10, `${String(count(long))} of 10`),
  )
  await check('after reopening, the last save is the one named, 10 of 10', async () =>
    must(count(file) === 10, `${String(count(file))} of 10`),
  )
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
note(failed() ? 'SOME FAILED' : 'ALL PASSED')
process.exit(failed() ? 1 : 0)
