// Mexerica: an Agent of before on the installed Desktop: built-in AI, Pi, built-in AI, Pi, by the
// buttons a person presses, on a key of their own. Only the model provider is simulated.
// On a disposable computer: node scripts/e2e/pi-installed-move.ts --app <executable>.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { launch, openAgent, reload, shot, signIn, windows } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import {
  answer,
  ask,
  cards,
  checkScreen,
  connect,
  kept,
  number,
  offers,
  pressMove,
  refused,
  say,
} from './pi-installed-move-app.ts'
import {
  carried,
  complete,
  INSTRUCTION,
  KEY,
  once,
  sameAi,
  unanswered,
} from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { startServer } from './pi-installed-server.ts'
import { stopAll } from './processes.ts'
import { agentOn } from './run-pi-common.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Step } from './mexerica-ai-steps.ts'
import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const executable = resolve(values.app!)
const LONG = 40
let app: Open | undefined
const { note, passed, fail, done, failed } = report(() => app)

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const server = await startServer({
    MEXERICA_ENGINE_ENABLED: 'true',
    MEXERICA_ENGINE_PI_MOVE: 'true',
  })
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`

  process.env.MEXERICA_API_URL = stack.apiUrl
  const root = profile()

  app = await launch(executable, stack.email, root)
  await signIn(app)
  const { page } = app
  const runtimes = async () =>
    ((await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json)
      .runtimes as Json[]

  // The screen keeps a new key for Pi on a computer that has one, so an Agent of before is made
  // the way it was: the key goes to the built-in AI by the app's own channel.
  await connect(page, stack.teamId, ai.baseUrl, KEY)
  const engine = await until(
    'the built-in AI to be online',
    async () =>
      (await runtimes()).find((r) => r.provider === 'mexerica-engine' && r.local?.signedIn),
    3 * 60_000,
  )

  note(
    'The key was connected to the built-in AI through the app channel engineConnect, not the form',
  )
  const made = await as('POST', `/agent/bots?${team}`, {
    title: 'Old Agent',
    runtimeId: engine.id,
    agentRuntime: 'mexerica-engine',
  })

  must(made.status === 201, `the Agent to be made, got ${made.text}`)
  const id = String((made.body as Json).sessionId)
  const agent = await agentOn(stack, engine.id, { id })
  const told = await as('PATCH', `/agent/conversations/${id}/instructions?${team}`, {
    instructions: `Your instruction word is ${INSTRUCTION}.`,
  })

  must(told.status === 200, `the instructions to be saved, got ${told.text}`)
  await agent.fullAccess(false)
  await reload(page)
  await openAgent(page, 'Old Agent')

  const userId = String(engine.local.ownerUserId)
  const workspace = join(
    root,
    'app-data',
    'Mexerica',
    'local-runtime',
    'users',
    userId,
    'workspace',
  )
  const file = join(workspace, 'moved.txt')
  const sent: number[] = []
  const replies: number[] = []
  const runtimeOf = async () => String((await agent.read()).runtimeId)
  const pi = async () => (await runtimes()).find((r) => r.provider === 'pi' && r.local?.online)
  let i = 0
  /** What went wrong after a move and does not stop the rest from being seen. */
  const wrong: string[] = []

  /** One numbered exchange, with what the AI was sent for it. */
  const talk = async (before: Step[] = [], long = true) => {
    const from = ai.requests.length

    i++
    const pressed = await say(page, agent, i, { before, long })

    sent.push(i)
    replies.push(i)

    return { cards: pressed, requests: ai.requests.slice(from) }
  }
  const screen = async (label: string) => {
    note(`${label}: on screen ${await checkScreen(page, sent, replies)}`)
    await shot(page, label)
  }

  const asked: [string, string][] = []

  /** The Agent on Pi asks, the way back is refused, the person answers once, and only then. */
  const questionThenBack = async (question: string) => {
    const action = 'Go back to the built-in AI'
    const source = await runtimeOf()

    i++
    const option = await ask(page, agent, i, question)

    sent.push(i)
    must((await cards(page, question)) === 1, 'the question once')
    await pressMove(page, action)
    await refused(page)
    must((await runtimeOf()) === source, 'the Agent to stay while a question is open')
    must((await cards(page, question)) === 1, 'the question still once after the refusal')
    passed('the way back is refused while a question is open, which stays, once')
    const from = ai.requests.length

    await answer(page, question, option)
    await until('the answer to reach the AI', async () => ai.requests.length > from, 2 * 60_000)
    await agent.idle()
    const delivered = ai.requests
      .slice(from)
      .filter((r) => JSON.stringify(r.messages.at(-1)).includes(option))
    const last = JSON.stringify(delivered[0]?.messages.at(-1)).slice(0, 400)

    note(
      [option, 'requests', ai.requests.length - from, 'carrying it', delivered.length, last].join(
        ' ',
      ),
    )
    must(delivered.length === 1, 'the answer to reach the AI once')
    await page
      .getByText(`REPLY-${number(i)}`, { exact: true })
      .first()
      .waitFor()
    replies.push(i)
    passed('the answer to the question reaches the AI once')
    const inChat = await kept(page, question, option)

    must(inChat === '1,1', `the question and its answer once each, got ${inChat}`)
    await pressMove(page, action)
    await until('the Agent back on the built-in AI', async () => (await runtimeOf()) === engine.id)
    const after = await kept(page, question, option)

    must(after === '1,1', `the question and its answer once each after the move, got ${after}`)
    passed('the way back then passes, and the question and its answer stay once each')
    asked.push([question, option])
  }
  /** The first exchange after a move: what arrived, by numbers. */
  const arrived = async (label: string) => {
    const known = { sent: sent.length, replies: replies.length }
    const first = await talk([], false)
    const got = carried(first.requests[0]!)

    note(
      `${label}: history sent to the AI: ${String(got.sent.distinct - 1)} of ${String(known.sent)} messages (${String(got.sent.all)} mentions), ${String(got.replies.distinct)} of ${String(known.replies)} answers (${String(got.replies.all)} mentions), ${String(got.chars)} characters, instructions ${String(got.instructions)}x`,
    )
    sameAi(first.requests)
    once(first.requests)
    await screen(label)
    const way = label.startsWith('on-pi') ? 'Go back to the built-in AI' : 'Switch to Pi'
    const offered = await offers(page, way)

    note(`${label}: the details offer "${way}": ${offered ? 'yes' : 'NO, the other way still'}`)
    if (!offered) wrong.push(`${label}: the details still offer the way taken`)
    // Pi gets the whole conversation; the built-in AI its most recent part.
    if (label.startsWith('on-pi') && !complete(got, [known.sent, known.replies]))
      wrong.push(`${label}: not every earlier message and answer arrived once`)
    const lost = unanswered(got, number(i))

    note(`${label}: answers missing for carried messages: [${lost.join()}]`)
    if (lost.length) wrong.push(`${label}: carried messages without their answer`)
    passed(`${label}: same key and model, instructions once, nothing lost or repeated on screen`)
  }

  for (let n = 0; n < LONG; n++) await talk()
  const before = carried(ai.requests.at(-1)!)

  note(
    `built-in AI after ${String(LONG)} messages: ${String(before.chars)} characters sent, ${String(before.sent.distinct)} messages, instructions ${String(before.instructions)}x`,
  )
  must(before.chars > 32_000, 'a conversation longer than what a move carries')
  sameAi(ai.requests)
  once(ai.requests)
  await screen('long-conversation')
  passed('a long conversation on the built-in AI, with the key and the instructions')

  await pressMove(page, 'Switch to Pi')
  await until(
    'the Agent on Pi',
    async () => (await runtimeOf()) === String((await pi())?.id),
    3 * 60_000,
  )
  await arrived('on-pi')

  const granted = await as('PATCH', `/agent/conversations/${id}/credentials`, {
    teamId: stack.teamId,
    credentialAccess: { mcpServerIds: [server.connectorId] },
  })

  must(granted.status === 200, `the connector to be granted, got ${granted.text}`)
  const order: Step = { tool: 'mcp__orders__find_order', args: { number: '42' } }

  await talk(
    [
      { tool: 'write', args: { path: 'moved.txt', content: 'MADE-ON-PI\n' } },
      {
        tool: 'edit',
        args: { path: 'moved.txt', edits: [{ oldText: 'MADE-ON-PI', newText: 'EDITED-ON-PI' }] },
      },
    ],
    false,
  )
  must(existsSync(file) && readFileSync(file, 'utf8') === 'EDITED-ON-PI\n', 'the file on disk')
  passed('on Pi a file is made and edited on disk')
  await talk([order], false)
  must(
    server.orders.calls.length === 1,
    `one connector call, got ${String(server.orders.calls.length)}`,
  )
  passed('on Pi the connector is called once for one request')

  await questionThenBack('QUESTION-ON-PI')
  await arrived('back-on-built-in')
  await talk([], false)
  must(readFileSync(file, 'utf8') === 'EDITED-ON-PI\n', 'the file to stay on disk')
  must(server.orders.calls.length === 1, 'no connector call by itself')

  await pressMove(page, 'Switch to Pi')
  await until('the Agent on Pi again', async () => (await runtimeOf()) === String((await pi())?.id))
  await arrived('on-pi-again')
  await talk([order], false)
  must(server.orders.calls.length === 2, `a second call, got ${String(server.orders.calls.length)}`)
  must(readFileSync(file, 'utf8') === 'EDITED-ON-PI\n', 'the file to stay on disk')
  for (const [question, option] of asked) {
    const end = await kept(page, question, option)

    must(end === '1,1', `${question} and its answer once each at the end, got ${end}`)
  }
  sameAi(ai.requests)
  await screen('at-the-end')
  passed('on Pi again the connector answers once more, the file is there and nothing repeats')

  must(!wrong.length, `nothing wrong after the moves, got ${wrong.join('; ')}`)
  note(
    `${failed() ? 'SOME FAILED, passed' : 'ALL PASSED:'} ${String(done.length)} steps; ${String(ai.requests.length)} simulated AI requests; ${number(i)} numbered messages`,
  )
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
