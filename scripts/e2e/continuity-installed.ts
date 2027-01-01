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
    box().evaluate((e) => `${e.closest('main')?.innerText.split('\n')[0] ?? '?'} [${e.textContent ?? ''}]`)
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
  let before = 'Typing 00'

  for (let i = 1; i <= 10; i++) {
    const title = `Typing ${String(i).padStart(2, '0')}`
    const text = `probe-${String(i)}-end`
    const enterFirst = i % 2 === 1

    await make(title)
    await reload(page)
    await box().waitFor()
    await page.getByRole('tab', { name: /^Conversations/ }).click()
    const holds = held

    await page.locator('[data-sidebar-row]').filter({ hasText: title }).first().click()
    await until('the new chat to be asked for', async () => held > holds, 30_000)
    await sleep(500)
    const typedIn = await boxSays()

    await box().click()
    await page.keyboard.insertText(text)
    if (enterFirst) await page.keyboard.press('Enter')
    await sleep(HOLD_MS + 4000)
    const shownAfter = await boxSays()

    if (!enterFirst) await page.keyboard.press('Enter')
    await sleep(5000)
    const newBox = await boxSays()

    if (i <= 2) await shot(page, `typing-${String(i)}-new`)
    await openAgent(page, before)
    await sleep(2000)
    const oldBox = await boxSays()

    note(
      `round ${String(i)} (Enter ${enterFirst ? 'before' : 'after'} the chat arrives): typed in {${typedIn}}; after arrival {${shownAfter}}; new box {${newBox}}; previous box {${oldBox}}; server has it in: ${await sentTo(text)}`,
    )
    await openAgent(page, title)
    await until('the new chat again', async () => (await boxSays()).includes(title), 30_000)
    before = title
  }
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
