import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const out = process.argv[process.argv.indexOf('--saida') + 1]
mkdirSync(out, { recursive: true })
const server = createServer((_, res) =>
  res
    .writeHead(200, { 'content-type': 'text/html' })
    .end('<!doctype html><title>Tab identity proof</title>'),
)
await new Promise((done, fail) => server.once('error', fail).listen(0, '127.0.0.1', done))
const uri = `http://127.0.0.1:${server.address().port}/`
const profile = join(process.env.RUNNER_TEMP, 'edge-tabs-profile')
const edge = spawn(
  join(process.env['ProgramFiles(x86)'], 'Microsoft/Edge/Application/msedge.exe'),
  [
    `--user-data-dir=${profile}`,
    '--remote-debugging-port=0',
    '--no-first-run',
    '--new-window',
    uri,
  ],
  { stdio: 'ignore' },
)
let socket
try {
  const portFile = join(profile, 'DevToolsActivePort')
  for (let n = 0; n < 60 && !existsSync(portFile); n++) await sleep(250)
  const [port, endpoint] = readFileSync(portFile, 'utf8').trim().split(/\r?\n/)
  socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`)
  await new Promise((done, fail) => {
    socket.addEventListener('open', done, { once: true })
    socket.addEventListener('error', fail, { once: true })
  })
  let id = 0
  const send = (method, params = {}, sessionId) =>
    new Promise((done, fail) => {
      const req = ++id
      const receive = (message) => {
        const answer = JSON.parse(message.data)
        if (answer.id !== req) return
        socket.removeEventListener('message', receive)
        if (answer.error) fail(new Error(answer.error.message))
        else done(answer.result)
      }
      socket.addEventListener('message', receive)
      socket.send(JSON.stringify({ id: req, method, params, ...(sessionId && { sessionId }) }))
    })
  const readTab = async (targetId, url = uri) => {
    await send('Target.activateTarget', { targetId })
    await sleep(650)
    const target = (await send('Target.getTargetInfo', { targetId })).targetInfo
    assert.equal(target.url, url)
    assert.equal(target.title, 'Tab identity proof')
    const query = spawnSync(
      'pwsh',
      [
        '-NoProfile',
        '-File',
        join(import.meta.dirname, 'tab-proof.ps1'),
        '-EdgePid',
        String(edge.pid),
      ],
      {
        encoding: 'utf8',
        timeout: 8_000,
      },
    )
    if (query.status !== 0) throw new Error(query.stderr || `UI Automation exit ${query.status}`)
    const native = JSON.parse(query.stdout)
    assert.equal(native.Address, url)
    return native
  }
  let opening
  for (let n = 0; n < 30 && !opening; n++) {
    const { targetInfos } = await send('Target.getTargets')
    opening = targetInfos.find((t) => t.url === uri && t.type === 'page')
    if (!opening) await sleep(250)
  }
  assert.ok(opening)
  const a = opening.targetId
  const b = (await send('Target.createTarget', { url: uri })).targetId
  assert.notEqual(a, b)
  const first = await readTab(a)
  const again = await readTab(a)
  const second = await readTab(b)
  const returned = await readTab(a)
  await send('Target.closeTarget', { targetId: a })
  const c = (await send('Target.createTarget', { url: uri })).targetId
  const reopened = await readTab(c)
  const { sessionId } = await send('Target.attachToTarget', { targetId: c, flatten: true })
  const changed = `${uri}?changed=1`
  await send('Page.navigate', { url: changed }, sessionId)
  const navigated = await readTab(c, changed)
  const report = {
    twoTabsFound: [first, again, second, returned, reopened, navigated].every((x) => x.Count === 2),
    stable: first.Id === again.Id,
    distinguishesDuplicates: first.Id !== second.Id,
    switchesBack: first.Id === returned.Id,
    distinguishesReopened: reopened.Id !== first.Id,
    stableOnNavigation: navigated.Id === reopened.Id,
    readMs: [first, again, second, returned, reopened, navigated].map((x) => x.Ms),
  }
  writeFileSync(join(out, 'tabs.json'), JSON.stringify(report))
  console.log(JSON.stringify(report))
  if (Object.values(report).includes(false)) process.exitCode = 1
} finally {
  socket?.close()
  edge.kill()
  server.close()
}
