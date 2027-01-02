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
  const noKey = async () => {
    await sleep(1500)
    const no = page.getByRole('button', { name: /^Don.t use$/ })

    if (await no.isVisible()) await no.click()
  }

  await reload(page)
  await noKey()
  const row = (title: string) =>
    page.locator('[data-sidebar-row]').filter({ hasText: title }).first()

  await page.getByRole('tab', { name: /^Conversations/ }).click()
  for (const title of ['Alfa', 'Bravo']) {
    await row(title).click()
    await sleep(3000)
  }
  page.on('console', (m) => note(`console ${m.type()}: ${m.text().slice(0, 300)}`))
  let lost = 0
  let trace: string[] = []

  page.on('request', (r) => {
    if (r.method() === 'POST')
      trace.push(
        `${String(Date.now() % 100_000)} > ${r.url().replace(/^.*?:\d+/u, '')} ${(r.postData() ?? '').slice(0, 120)}`,
      )
  })
  page.on('response', (r) => {
    if (r.request().method() === 'POST')
      trace.push(
        `${String(Date.now() % 100_000)} < ${String(r.status())} ${r.url().replace(/^.*?:\d+/u, '')}`,
      )
  })
  const total = Number(process.env.ROUNDS ?? 50)

  for (let i = 0; i < total; i++) {
    const wait = i % 2 ? 5000 : 3000 + ((i * 370) % 7000)
    trace = []
    const text = `probe-${String(i + 1)}-end`

    slowing = false
    await reload(page)
    await noKey()
    await page.getByRole('tab', { name: /^Conversations/ }).click()
    await row('Alfa').click()
    await box().waitFor()
    await sleep(1500)
    slowing = true
    const at = (await box().boundingBox())!

    await row('Bravo').click()
    // What the box on screen is and holds, every 50 ms: a new element gets a new number.
    await page.evaluate(() => {
      const w = window as unknown as { seen: string[]; timer: number; n: number }
      let last = ''

      w.seen = []
      w.n = 0
      const start = performance.now()

      clearInterval(w.timer)
      w.timer = window.setInterval(() => {
        const e = [
          ...document.querySelectorAll<HTMLElement>('[role="textbox"][contenteditable]'),
        ].find((x) => x.checkVisibility())
        const el = e as (HTMLElement & { tag?: number }) | undefined

        if (el && !el.tag) el.tag = ++w.n
        const now = `box ${String(el?.tag ?? '-')} [${el?.textContent ?? ''}] ${el?.closest('main')?.innerText.split('\n')[0] ?? ''} focus=${String(document.activeElement === el)}`

        if (now !== last) w.seen.push(`${String(Math.round(performance.now() - start))} ${now}`)
        last = now
      }, 50)
    })
    await sleep(wait)
    // As on the run that lost it: where the box was, not where it is now.
    await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2)
    await page.keyboard.insertText(text)
    await sleep(i % 2 ? 10_000 : 1000 + ((i * 530) % 9000))
    await page.keyboard.press('Enter')
    await sleep(3000)
    slowing = false
    await sleep(3000)
    const seen = await page.evaluate(() => (window as unknown as { seen: string[] }).seen)
    const kept = await boxSays()
    let where = await sentTo(text)
    const asked = Date.now()

    // A send still queued behind the held reads is late, not lost: wait for it before any reload.
    while (where !== 'Bravo' && !kept.includes(text) && Date.now() - asked < 60_000) {
      await sleep(2000)
      where = await sentTo(text)
    }
    const late = Math.round((Date.now() - asked) / 1000)

    if (late > 1) note(`round ${String(i + 1)} arrived or given up ${String(late)} s after the first check`)
    const bad = where !== 'Bravo' && !kept.includes(text)

    if (bad) lost++
    note(
      `round ${String(i + 1)} wait ${String(wait)}: ${bad ? 'LOST' : where === 'Bravo' ? 'sent' : 'kept'}; sent to ${where}`,
    )
    if (bad) {
      note(seen.join(' | '))
      note(trace.join(' | ').slice(0, 2500))
      note(
        `toasts: ${(await page.locator('[data-sonner-toast], [role="status"], [role="alert"]').allInnerTexts()).join(' / ').slice(0, 400)}`,
      )
      await shot(page, `lost-${String(i + 1)}`)
    }
  }
  note(`lost ${String(lost)} of ${String(total)}`)
  must(lost === 0, 'nothing typed lost')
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
