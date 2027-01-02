// Disposable proof, never merged: two desktop assistants get the same everyday requests on this
// machine, with invented sites and files. This half only carries connections and commands.
import { spawn, spawnSync } from 'node:child_process'
import { constants, generateKeyPairSync, privateDecrypt } from 'node:crypto'
import * as fs from 'node:fs'
import { connect, createServer } from 'node:net'
import * as os from 'node:os'
import * as path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: { saida: { type: 'string' }, rodadas: { type: 'string' } },
})
const published = path.resolve(values.saida)
const results = path.join(published, 'resultados')
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'desktop-proof-private-'))
fs.mkdirSync(published)
fs.mkdirSync(results)
const totals = path.join(results, 'resumo.json')
const report = (state) => fs.writeFileSync(totals, JSON.stringify({ state }) + '\n')
report('preparing')
const began = Date.now()
const say = (line) =>
  console.log(String(Math.round((Date.now() - began) / 1000)).padStart(4) + 's ' + line)

// 1. Is there a real desktop here? Notepad, a picture, a click and typing with SendInput.
function runProbe(file, command, args) {
  const log = fs.openSync(path.join(out, file), 'w')
  try {
    return spawnSync(command, args, {
      env: { ...process.env, RUNNER_TEMP: out },
      stdio: ['ignore', log, log],
      timeout: 120_000,
    })
  } finally {
    fs.closeSync(log)
  }
}
const proof = runProbe('desktop.log', 'pwsh', [
  '-NoProfile',
  '-File',
  path.join(import.meta.dirname, 'tela.ps1'),
  '-Saida',
  out,
])
say('desktop proof: ' + (proof.status === 0 ? 'PASSED' : 'FAILED'))
if (proof.status !== 0) process.exitCode = 1
const edge = runProbe('edge.log', process.execPath, [
  path.join(import.meta.dirname, 'edge-read.mjs'),
  '--saida',
  out,
])
say('Edge accessibility probe: ' + (edge.status === 0 ? 'PASSED' : 'FAILED'))

// 2. The address is never in the branch nor in the log: it comes encrypted for this run's own key.
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const board = 'https://ntfy.sh/desktop-proof-' + process.env.GITHUB_SHA
const mine = publicKey.export({ type: 'spki', format: 'der' }).toString('base64')

await fetch(board, { method: 'POST', body: 'k ' + mine })
let given
for (const end = Date.now() + 240_000; !given && Date.now() < end; await sleep(3000)) {
  const text = await fetch(board + '/json?poll=1&since=10m')
    .then((r) => r.text())
    .catch(() => '')
  for (const line of text.split('\n').filter(Boolean)) {
    const { message = '' } = JSON.parse(line)
    if (!message.startsWith('a ')) continue
    try {
      given = JSON.parse(
        privateDecrypt(
          { key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' },
          Buffer.from(message.slice(2), 'base64'),
        ).toString(),
      )
    } catch {}
  }
}
if (!given) {
  report('no_bridge')
  throw new Error('no answer')
}
const { address, pass } = given
console.log('::add-mask::' + address)
console.log('::add-mask::' + pass)

// 3. One socket for orders, one more for each connection carried.
const dial = (what) => {
  const socket = new WebSocket('wss://' + address + '/' + what, [pass])
  socket.binaryType = 'arraybuffer'
  return socket
}
function join(tcp, socket) {
  const early = []
  tcp.on('data', (data) => (socket.readyState === 1 ? socket.send(data) : early.push(data)))
  socket.addEventListener('open', () => early.splice(0).forEach((data) => socket.send(data)))
  socket.addEventListener('message', ({ data }) => tcp.write(Buffer.from(data)))
  socket.addEventListener('close', () => tcp.end())
  socket.addEventListener('error', () => tcp.destroy())
  tcp.on('close', () => socket.close())
  tcp.on('error', () => socket.close())
}
const AsyncFunction = (async () => {}).constructor
const shared = {}
const kit = { fs, path, os, spawn, spawnSync, sleep, out, published, shared, say }
const orders = {
  listen: ({ port, to }) =>
    new Promise((done, fail) =>
      createServer((tcp) => join(tcp, dial('to/' + to)))
        .on('error', fail)
        .listen(port, '127.0.0.1', () => done(true)),
    ),
  back: async ({ conn, port }) => {
    join(connect(port, '127.0.0.1'), dial('back/' + conn))
    return true
  },
  run: async ({ code, input }) => new AsyncFunction('kit', 'input', code)(kit, input),
}
let over = false
while (!over && Date.now() - began < 36 * 60_000) {
  const main = dial('orders')
  await new Promise((done) => {
    const alive = setInterval(() => main.readyState === 1 && main.send('{}'), 15_000)
    main.addEventListener('open', () => say('connected'))
    main.addEventListener('message', async ({ data }) => {
      const { id, kind, ...rest } = JSON.parse(String(data))
      if (kind === 'over') {
        over = true
        main.close()
        return
      }
      const answer = await orders[kind](rest).then(
        (value) => ({ id, value }),
        (error) => ({ id, error: String(error?.stack ?? error) }),
      )
      if (main.readyState === 1) main.send(JSON.stringify(answer))
    })
    const end = () => {
      clearInterval(alive)
      done()
    }
    main.addEventListener('close', end)
    main.addEventListener('error', end)
    setTimeout(end, Math.max(0, 36 * 60_000 - (Date.now() - began)))
  })
  if (!over) await sleep(2000)
}
say('over')
process.exit()
