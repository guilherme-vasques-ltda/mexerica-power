// Where a message goes when it is typed while a new Agent's chat is still being made, on the
// installed Desktop. The server's answer to the new chat is held. Only the model is simulated.
import { createServer, request as forward } from 'node:http'
import { connect as dial } from 'node:net'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

import { must } from './binding-access-scenarios.ts'
import { launch, openAgent, reload, shot, signIn } from './pi-installed-app.ts'
import { startMoveAi } from './pi-installed-move-ai.ts'
import { connect } from './pi-installed-move-app.ts'
import { KEY } from './pi-installed-move-checks.ts'
import { report } from './pi-installed-report.ts'
import { endStores, startServer } from './pi-installed-server.ts'
import { artifacts, freePorts, stopAll } from './processes.ts'
import { close, profile, until } from './wikis-app-open.ts'

import type { Json } from './run-pi-common.ts'
import type { Open } from './wikis-app-open.ts'

const { values } = parseArgs({ options: { app: { type: 'string' } } })
const executable = resolve(values.app!)
const HOLD_MS = 4000
let app: Open | undefined
let proxy: ReturnType<typeof createServer> | undefined
const { note, fail, failed } = report(() => app)
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

try {
  note(`System: ${process.platform} ${process.arch}; app: ${executable}`)
  const server = await startServer({
    MEXERICA_ENGINE_ENABLED: 'true',
    MEXERICA_ENGINE_PI_MOVE: 'true',
  })
  const ai = await startMoveAi(['first', 'second'])
  const { stack, as } = server
  const team = `teamId=${stack.teamId}`
  const to = new URL(stack.apiUrl)
  const [port] = await freePorts(1)
  let held = 0

  proxy = createServer((req, res) => {
    const slow = req.method === 'POST' && req.url?.split('?')[0] === '/agent/channels'
    const out = forward(
      {
        host: to.hostname,
        port: to.port,
        path: req.url,
        method: req.method,
        headers: req.headers,
      },
      (answer) => {
        const pass = () => {
          res.writeHead(answer.statusCode!, answer.headers)
          answer.pipe(res)
        }

        if (slow) {
          held++
          setTimeout(pass, HOLD_MS)
        } else pass()
      },
    )

    out.on('error', () => res.destroy())
    req.pipe(out)
  })
  proxy.on('upgrade', (req, socket, head) => {
    const out = dial(Number(to.port), to.hostname, () => {
      const headers = req.rawHeaders.reduce(
        (all, v, i) => all + (i % 2 ? `${v}\r\n` : `${v}: `),
        '',
      )

      out.write(`${req.method!} ${req.url!} HTTP/1.1\r\n${headers}\r\n`)
      out.write(head)
      out.pipe(socket)
      socket.pipe(out)
    })

    out.on('error', () => socket.destroy())
    socket.on('error', () => out.destroy())
  })
  await new Promise<void>((done) => proxy!.listen(port, '127.0.0.1', done))
  process.env.MEXERICA_API_URL = `http://127.0.0.1:${String(port)}`
  app = await launch(executable, stack.email, profile())
  await signIn(app)
  const { page } = app

  await connect(page, stack.teamId, ai.baseUrl, KEY)
  const engine = await until(
    'the built-in AI to be online',
    async () =>
      (
        (await as('GET', `/teams/${stack.teamId}/agent-runtimes?mexericaEngine=1`)).body as Json
      ).runtimes.find((r: Json) => r.provider === 'mexerica-engine' && r.local?.signedIn),
    3 * 60_000,
  )
  const make = async (title: string) => {
    const made = await as('POST', `/agent/bots?${team}`, {
      title,
      runtimeId: engine.id,
      agentRuntime: 'mexerica-engine',
    })

    must(made.status === 201, `the Agent to be made, got ${made.text}`)
  }
  const box = () => page.getByRole('textbox', { name: 'Message' }).filter({ visible: true }).first()
  const boxSays = () =>
    box().evaluate(
      (e) => `${e.closest('main')?.innerText.split('\n')[0] ?? '?'} [${e.textContent ?? ''}]`,
    )
  /** Where the server has this text: the title of each chat that holds it. */
  const sentTo = async (text: string) => {
    const listed = (await as('GET', `/agent/conversations?${team}&scope=mine&kind=channel`))
      .body as Json
    const found: string[] = []

    for (const chat of listed.conversations as Json[]) {
      const read = await as('GET', `/agent/conversations/${String(chat.sessionId)}?${team}`)

      if (read.text.includes(text)) found.push(String(chat.title ?? chat.sessionId))
    }

    return found.join(', ') || 'no chat'
  }

  await make('Typing 00')
  await reload(page)
  await openAgent(page, 'Typing 00')
  await until('the first chat', async () => (await boxSays()).includes('Typing 00'), 60_000)
  // A group of two Agents: what is left on screen in half of the rounds.
  await make('Typing helper')
  const bots = ((await as('GET', `/agent/conversations?${team}&scope=mine&limit=50`)).body as Json)
    .conversations as Json[]
  const group = String(
    ((await as('POST', '/agent/channels', { teamId: stack.teamId, group: true })).body as Json)
      .sessionId,
  )

  for (const bot of bots.filter((b) => /Typing/u.test(String(b.title)))) {
    const joined = await as('POST', `/agent/conversations/${group}/agents`, {
      teamId: stack.teamId,
      sessionId: bot.sessionId,
    })

    must(joined.status < 300, `the Agent to join the group, got ${joined.text}`)
  }
  const named = await as('POST', `/agent/conversations/${group}/channel-messages`, {
    teamId: stack.teamId,
    text: 'group-room-here',
  })

  must(named.status < 300, `the group to have a message, got ${named.text}`)
  let before = 'group-room-here'
  let previous = 'Typing 00'
  const results: boolean[] = []

  for (let i = 1; i <= 10; i++) {
    const title = `Typing ${String(i).padStart(2, '0')}`
    const text = `probe-${String(i)}-end`
    const enterFirst = i % 2 === 1

    const inGroup = i > 5

    before = inGroup ? 'group-room-here' : previous
    await make(title)
    await reload(page)
    await openAgent(page, before)
    await sleep(1500)
    const typedIn = await boxSays()
    const at = (await box().boundingBox())!
    const holds = held

    await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
    await until('the new chat to be asked for', async () => held > holds, 30_000)
    await sleep(500)
    // Where the old box is, as a person would click and type.
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
    await page.keyboard.insertText(text)
    if (enterFirst) await page.keyboard.press('Enter')
    await sleep(HOLD_MS + 4000)
    if (!enterFirst) await page.keyboard.press('Enter')
    await sleep(3000)
    const newBox = await boxSays()

    await box().click()
    await page.keyboard.insertText(`after-${String(i)}-end`)
    await page.keyboard.press('Enter')
    await sleep(5000)
    const arrived = await sentTo(`after-${String(i)}-end`)

    if (i === 1 || i === 6) await shot(page, `typing-${String(i)}-new`)
    await openAgent(page, before)
    await sleep(2000)
    const oldBox = await boxSays()
    const early = await sentTo(text)
    const good =
      early === 'no chat' &&
      arrived !== 'no chat' &&
      !oldBox.includes(text) &&
      !newBox.includes(text)

    results.push(good)
    note(
      `round ${String(i)} (${inGroup ? 'group' : 'Agent'} on screen, Enter ${enterFirst ? 'before' : 'after'}): ${good ? 'ok' : 'BAD'}; typed in {${typedIn}}; old box {${oldBox}}; early text in: ${early}; text typed after in: ${arrived}`,
    )
    previous = title
  }
  note(`nothing reached the previous conversation: ${String(results.filter(Boolean).length)} of 10`)
  must(results.filter(Boolean).length === 10, 'ten rounds to be good')
} catch (error) {
  await fail(error)
} finally {
  if (app) await close(app).catch(() => {})
  proxy?.close()
  await stopAll()
  endStores()
}
note(failed() ? 'SOME FAILED' : 'ALL PASSED')
process.exit(failed() ? 1 : 0)
