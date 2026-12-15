// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Usage: node test-fixtures/stream-pacing/measure-hidden.mjs <label>=<built dir> [...]
// Times "end received -> final state" while another tab hides the chat, as switching
// to another app does. Raw DevTools protocol: automation drivers keep pages visible.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join, normalize } from 'node:path'

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }
const TURNS = Number(process.env.PACING_HIDDEN_TURNS ?? '3')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function serve(dir) {
  const server = createServer((req, res) => {
    let file = join(dir, normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)))

    if (!file.startsWith(dir) || !existsSync(file) || statSync(file).isDirectory())
      file = join(dir, 'index.html')
    res.setHeader('content-type', TYPES[extname(file)] ?? 'application/octet-stream')
    createReadStream(file).pipe(res)
  })

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)))
}

async function connect(url) {
  const ws = new WebSocket(url)
  const pending = new Map()
  let id = 0

  await new Promise((resolve) => (ws.onopen = resolve))
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data)
    const settle = Number.isInteger(message.id) ? pending.get(message.id) : undefined

    if (typeof settle !== 'function') return
    pending.delete(message.id)
    settle(message)
  }

  return {
    evaluate: (expression) =>
      new Promise((resolve) => {
        id += 1
        pending.set(id, (m) => resolve(m.result?.result?.value))
        ws.send(
          JSON.stringify({
            id,
            method: 'Runtime.evaluate',
            params: { expression, awaitPromise: true, returnByValue: true },
          }),
        )
      }),
    close: () => ws.close(),
  }
}

const TURN = `(async (n) => {
  window.pacing.newTurn()
  await new Promise((r) => setTimeout(r, 0))
  for (let k = 0; k < 40; k += 1) window.pacing.delta('Texto chegando com o chat escondido. ')
  const host = document.querySelector('[data-ended]')
  const t0 = performance.now()
  window.pacing.end()
  const cap = new Promise((resolve) => setTimeout(() => resolve('cap'), 60000))
  const finished = new Promise((resolve) => {
    const done = () => host.getAttribute('data-ended') === String(n)
    if (done()) return resolve(null)
    const observer = new MutationObserver(() => { if (done()) { observer.disconnect(); resolve(null) } })
    observer.observe(host, { attributes: true })
  })
  const outcome = await Promise.race([finished, cap])
  return outcome === 'cap' ? '>60000' : Math.round(performance.now() - t0)
})`

for (const arg of process.argv.slice(2)) {
  const [label, dir] = arg.split('=')
  const server = await serve(dir)
  const port = 9300 + Math.floor(Math.random() * 600)
  const profile = mkdtempSync(join(tmpdir(), 'pacing-'))
  const origin = `http://127.0.0.1:${String(server.address().port)}/?history=30`
  const browser = spawn(
    process.env.CHROMIUM_PATH ?? '/usr/local/bin/chromium',
    [
      `--remote-debugging-port=${String(port)}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      origin,
    ],
    { stdio: 'ignore' },
  )

  await sleep(3_000)
  const targets = await (await fetch(`http://127.0.0.1:${String(port)}/json/list`)).json()
  const page = await connect(targets.find((t) => t.type === 'page').webSocketDebuggerUrl)

  while (!(await page.evaluate("'pacing' in window"))) await sleep(200)
  const visible = []

  for (let i = 1; i <= 2; i += 1) visible.push(await page.evaluate(`${TURN}(${String(i)})`))
  await fetch(`http://127.0.0.1:${String(port)}/json/new?about:blank`, { method: 'PUT' })
  await sleep(1_500)
  const state = await page.evaluate('document.visibilityState')
  const hidden = []

  for (let i = 3; i < 3 + TURNS; i += 1) hidden.push(await page.evaluate(`${TURN}(${String(i)})`))
  console.log(
    JSON.stringify({ build: label, visibleEndMs: visible, chat: state, hiddenEndMs: hidden }),
  )
  page.close()
  browser.kill()
  server.close()
  await sleep(500)
  rmSync(profile, { recursive: true, force: true })
}
