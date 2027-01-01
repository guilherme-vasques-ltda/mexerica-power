// Mexerica: what a long conversation keeps when its Agent changes AI, and what a tool test says when
// it proves nothing, on the installed Desktop. Only the model provider is simulated.
// On a disposable computer: node scripts/e2e/continuity-installed.ts --app <executable>.
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { answerBrowserDialog } from './agent-browser.ts'
import { must } from './binding-access-scenarios.ts'
import { dispatched, steps } from './mexerica-ai-steps.ts'
import { launch, openAgent, post, reload, shot, signIn, type } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { connect, number, pressMove } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { artifacts, stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { openFromSearch } from './ui.ts'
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

  await reload(page)
  await check('a tool test with no clear answer stays "not verified", 10 times', async () => {
    await openFromSearch(page, 'Settings')
    for (const name of [/^AI and voice$/u, /^AI for (Agents|Bots)$/u])
      await page.getByText(name).filter({ visible: true }).first().click()
    await shot(page, 'connect-your-ai')
    await page
      .getByRole('button', { name: /Add connection/u })
      .first()
      .click()
    await page
      .getByRole('button', { name: /Other compatible AI/u })
      .first()
      .click()
    await page.getByLabel('Address').first().fill(ai.baseUrl)
    await page.getByLabel('Access key').first().fill('e2e-other-key-0002')
    await page.getByRole('button', { name: 'Fetch models', exact: true }).click()
    await page.getByText(/models listed by/u).waitFor({ timeout: 30_000 })
    await page.getByRole('button', { name: 'Test key', exact: true }).click()
    await page.getByText('Key accepted', { exact: true }).waitFor({ timeout: 30_000 })
    const button = page.getByRole('button', { name: 'Test tools', exact: true })
    const panel = page.getByRole('region', { name: 'What this connection can do' })
    let good = 0

    for (let i = 1; i <= 10; i++) {
      const from = ai.requests.length

      await button.click()
      await answerBrowserDialog(page, {
        heading: 'Test tool use?',
        detail: 'The provider may charge for it.',
        button: 'Run test',
      })
      await until('the test to reach the AI', async () => ai.requests.length > from, 30_000)
      await page.getByText('Test inconclusive', { exact: true }).waitFor({ timeout: 30_000 })
      await until('the button back', async () => button.isEnabled(), 30_000)
      const said = await panel.innerText()

      must(/Not verified/u.test(said), `tools not verified, got ${said}`)
      must(/could not confirm/u.test(said), `the reason, got ${said}`)
      must(!/Unavailable|incompatible/iu.test(said), `nothing says unavailable, got ${said}`)
      good++
      if (i === 1) {
        await panel.scrollIntoViewIfNeeded()
        await shot(page, 'tool-test-inconclusive')
      }
    }
    note(`tool test: ${String(good)} of 10`)
  })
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

  await say(page, agent, GOAL)
  // The built-in AI only has the chat's own actions: the files are saved while on Pi.
  await move(agent, true)
  await say(page, agent, 'save the first file', [document('Older file')])
  await say(page, agent, 'save the second file', [document('Newer file')])
  const stored = async () =>
    ((await agent.read()).messages as Json[])
      .flatMap((m) => m.parts as Json[])
      .filter((p) => String(p.toolName ?? p.type).includes('bot_documents_create'))

  await check('the Agent saves two files in the Drive', async () => {
    const offered = ai.requests.at(-1)?.offered ?? []

    note(`offered actions: ${offered.join(' ')}`)
    note(`stored tool parts: ${JSON.stringify(await stored()).slice(0, 2500)}`)
    must((await stored()).length === 2, 'two files saved')
  })
  for (let i = 0; i < 37; i++) await say(page, agent, 'keep going', [], true)
  const saved = await stored()

  const ids = [...JSON.stringify(saved).matchAll(/"id\\?":\\?"([0-9a-f-]{36})/gu)].map((m) => m[1]!)
  const newest = ids.at(-1)

  note(`files saved: ${String(saved.length)}; newest document: ${newest ?? 'none'}`)
  await shot(page, 'long-conversation')

  const goal: boolean[] = []
  const file: boolean[] = []

  for (let i = 0; i < 10; i++) {
    const toPi = i % 2 === 1

    await move(agent, toPi)
    const request = await afterMove(agent)
    const at = request.indexOf('Earlier owner message:')

    goal.push(at >= 0 && request.slice(at, at + 2000).includes('OBJECTIVE-TANGERINE'))
    const line = /Last saved Drive document: ([0-9a-f-]{36}) \(version (\d+)\)/u.exec(request)

    file.push(!!line && line[1] === newest && line[2] === '1')
    const found = file.at(-1) ? 'yes' : `NO (${line?.[0] ?? 'no line'})`

    note(
      `move ${String(i + 1)} to ${toPi ? 'Pi' : 'built-in'}: goal ${goal.at(-1) ? 'yes' : 'NO'}; file ${found}; ${String(request.length)} characters`,
    )
    if (i === 0) await shot(page, 'after-move')
  }
  const count = (list: boolean[]) => list.filter(Boolean).length

  await check('the goal of a long conversation stays after changing AI, 10 of 10', async () =>
    must(count(goal) === 10, `${String(count(goal))} of 10`),
  )
  await check('the Agent is told the last file it saved, 10 of 10', async () =>
    must(count(file) === 10, `${String(count(file))} of 10`),
  )

  await check('a trashed file is not named', async () => {
    const path = `/agent/teams/${stack.teamId}/drive/documents/${newest ?? 'none'}`
    const read = await as('GET', path)
    const archived = await as('PATCH', path, {
      version: 1,
      change: { action: 'archive', expectedSequence: (read.body as Json).sequence },
    })

    note(`archive: ${String(archived.status)} ${archived.text.slice(0, 300)}`)
    must(archived.status === 200, 'the file to be archived')
    await move(agent, false)
    const request = await afterMove(agent)

    must(!request.includes('Last saved Drive document'), 'no reminder, and no older file instead')
  })
  await check('another Agent is told nothing of that file', async () => {
    const other = await newAgent('Other Agent')

    await say(page, other, 'hello')
    await move(other, true)
    const request = await afterMove(other)

    must(!request.includes('Last saved Drive document'), 'no reminder')
    must(!request.includes(newest ?? 'no file'), 'not the other Agent’s file')
    must(!request.includes('OBJECTIVE-TANGERINE'), 'not the other Agent’s goal')
  })
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  await stopAll()
  endStores()
}
note(failed() ? 'SOME FAILED' : 'ALL PASSED')
process.exit(failed() ? 1 : 0)
