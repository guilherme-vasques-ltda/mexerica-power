// Where a message goes when it is typed right after changing between two conversations that already
// exist, on the installed Desktop, with the server's answers held. Only the model is simulated.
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
  let slowing = false

  proxy = createServer((req, res) => {
    const path = req.url?.split('?')[0] ?? ''
    const slow =
      slowing &&
      ((req.method === 'POST' && path === '/agent/channels') ||
        (req.method === 'GET' && path.startsWith('/agent/conversations')))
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

  await make('Alfa')
  await make('Bravo')
  const bots = ((await as('GET', `/agent/conversations?${team}&scope=mine&limit=50`)).body as Json)
    .conversations as Json[]
  const group = async (marker: string) => {
    const id = String(
      ((await as('POST', '/agent/channels', { teamId: stack.teamId, group: true })).body as Json)
        .sessionId,
    )

    for (const bot of bots.filter((b) => ['Alfa', 'Bravo'].includes(String(b.title)))) {
      const joined = await as('POST', `/agent/conversations/${id}/agents`, {
        teamId: stack.teamId,
        sessionId: bot.sessionId,
      })

      must(joined.status < 300, `the Agent to join the group, got ${joined.text}`)
    }
    for (const [url, data] of [
      [`/agent/conversations/${id}/channel-messages`, { teamId: stack.teamId, text: marker }],
    ] as const) {
      const sent = await as('POST', url, data)

      must(sent.status < 300, `the group to have a message, got ${sent.text}`)
    }
    const named = await as('PATCH', `/agent/conversations/${id}/title`, {
      teamId: stack.teamId,
      title: marker,
    })

    note(`group ${marker}: naming ${String(named.status)} ${named.text.slice(0, 200)}`)
    must(named.status < 300, 'the group to take its name')
  }

  await group('Grupo Um')
  await group('Grupo Dois')
  await reload(page)
  const row = (title: string) =>
    page.locator('[data-sidebar-row]').filter({ hasText: title }).first()

  await page.getByRole('tab', { name: /^Conversations/ }).click()
  // Each Agent's own chat is made on the first visit: visit every conversation once.
  for (const title of ['Alfa', 'Bravo', 'Grupo Um', 'Grupo Dois']) {
    await row(title).click()
    await sleep(3000)
    note(`${title} on screen: ${await boxSays()}`)
  }
  const pairs = [
    ['Alfa', 'Bravo'],
    ['Alfa', 'Grupo Um'],
    ['Grupo Um', 'Alfa'],
    ['Grupo Um', 'Grupo Dois'],
  ] as const
  let bad = 0
  let n = 0

  for (const [from, to] of pairs) {
    const tally: Record<string, number> = {}

    for (let i = 0; i < 6; i++) {
      const wait = [0, 250, 5000][i % 3]!
      const enterAtOnce = i < 3
      const text = `probe-${String(++n)}-end`

      slowing = false
      await reload(page)
      await page.getByRole('tab', { name: /^Conversations/ }).click()
      await row(from).click()
      await box().waitFor()
      await sleep(1500)
      const typedIn = await boxSays()
      const at = (await box().boundingBox())!

      slowing = true
      await row(to).click()
      await sleep(wait)
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
      await page.keyboard.insertText(text)
      // What is under the hands at that moment: the header of the pane and what its box holds.
      const under = await page.evaluate(() => {
        const e = document.activeElement
        const main = e?.closest('main')

        return `${e?.getAttribute('role') ?? e?.tagName ?? '?'} ${main?.innerText.split('\n')[0] ?? 'no pane'} [${e?.textContent?.slice(0, 40) ?? ''}]`
      })
      if (enterAtOnce) await page.keyboard.press('Enter')
      await sleep(HOLD_MS * 2 + 2000)
      if (!enterAtOnce) await page.keyboard.press('Enter')
      await sleep(3000)
      slowing = false
      const newBox = await boxSays()

      await row(from).click()
      await sleep(2000)
      const oldBox = await boxSays()
      const where = await sentTo(text)
      // Bad: sent to, or left written in, the conversation that was being left.
      const wrong =
        where.includes(from) || oldBox.includes(text) || (where !== 'no chat' && where !== to)

      if (wrong) bad++
      const what = wrong
        ? 'BAD'
        : where === to
          ? 'sent to target'
          : newBox.includes(text)
            ? 'draft in target'
            : 'nowhere'

      tally[what] = (tally[what] ?? 0) + 1
      if (wrong || what !== 'sent to target' || i === 0)
        note(
          `${from} -> ${to}, ${String(wait)} ms, Enter ${enterAtOnce ? 'at once' : 'after'}: ${what}; typed in {${typedIn}}; new box {${newBox}}; old box {${oldBox}}; sent to: ${where}; under the hands {${under}}`,
        )
    }
    note(`${from} -> ${to}: ${JSON.stringify(tally)}`)
  }
  note(`held requests: ${String(held)}; wrong conversation: ${String(bad)} of ${String(n)}`)
  must(bad === 0, 'no text in the conversation being left')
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
