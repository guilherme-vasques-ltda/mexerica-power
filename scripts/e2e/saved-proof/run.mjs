// Disposable proof, never merged. Saves three requests as a person does and repeats each ten times.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from '../desktop-sign-in.ts'
import { openApp, openPanel, quitApp } from '../packaged-mac-app.ts'
import { artifacts, stopAll, until } from '../processes.ts'
import { put } from '../skyberga-requests/agent.mjs'
import { appDevice, isOpen, openBar, stateOf, type } from '../skyberga-requests/app.mjs'
import { startStack } from '../stack.ts'

const ROUNDS = Number(process.env.PROOF_ROUNDS ?? 10)
const out = (key, data) => console.log('PROOF ' + key + ' ' + JSON.stringify(data))
const sh = (command) => spawnSync('bash', ['-c', command], { encoding: 'utf8', timeout: 30_000 }).stdout?.trim() ?? ''
const runs = (name) => spawnSync('pgrep', ['-x', name]).status === 0
const close = async (...names) => {
  for (const name of names) spawnSync('pkill', ['-9', '-x', name])
  await until('apps to close', async () => !names.some(runs), 15_000)
  sh('open -a Finder')
  await sleep(700)
}
const picture = (name) => {
  const file = join(artifacts, name + '.png')
  spawnSync('screencapture', ['-x', file])
  sh('sips -s format jpeg -s formatOptions 70 -Z 1800 ' + JSON.stringify(file) + ' --out ' + JSON.stringify(file + '.jpg'))
  if (existsSync(file + '.jpg')) console.log('IMAGE ' + name + ' ' + readFileSync(file + '.jpg').toString('base64'))
}

// A page that tells this program what is in its fields after each letter.
const typed = {}
const page = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Ficha</title><style>body{font:16px system-ui;margin:30px}label{display:block;margin:12px 0 4px}input{font:inherit;padding:7px;width:310px}</style><h1>Ficha</h1>' +
  ['Nome completo', 'Cidade', 'Recado', 'Código'].map((l, i) => '<label for="f' + i + '">' + l + '</label><input id="f' + i + '">').join('') +
  '<script>const me=Math.random().toString(36).slice(2);fetch("/opened?"+me,{method:"POST"});document.querySelectorAll("input").forEach((f,i)=>f.oninput=()=>fetch("/typed?"+me+"&"+i,{method:"POST",body:f.value}))</script></html>'
const site = createServer(async (request, answer) => {
  const url = new URL(request.url, 'http://ficha.test')
  let body = ''
  for await (const part of request) body += part
  const [me, field] = url.search.slice(1).split('&')
  if (url.pathname === '/opened') { typed.last = me; typed[me] = {} }
  if (url.pathname === '/typed') typed[me][field] = body
  answer.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(request.method === 'GET' ? page : '')
})

const requests = join(artifacts, 'requests')
mkdirSync(requests, { recursive: true })
let app, panel, device
let turn = 0
const failures = []

/** What the Agent of the bench does in one turn: a fixed list of steps, with no model. */
async function agentDoes(ask, steps, reply) {
  const key = 'turn-' + String(++turn)
  const folder = join(requests, key)
  put(join(requests, 'asked.json'), { key, ask, device })
  await type(panel, ask)
  await until('the turn ' + key, async () => existsSync(join(folder, 'turn.json')), 90_000)
  put(join(folder, 'call-1.json'), { steps })
  await until('the steps of ' + key, async () => existsSync(join(folder, 'result-1.json')), 90_000)
  put(join(folder, 'answer.json'), { outcome: 'done', text: reply })
  await sleep(2500)
  const events = readFileSync(join(folder, 'events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
  const result = events.find(({ event }) => event === 'result')
  out('agent', { ask, status: result?.status, steps: result?.steps?.map(({ status, reason }) => reason ?? status) })
}
const saved = async () => (await panel.evaluate('window.mexericaSkyberga.saved.command({ type: "state" })'))?.state
/** The end of a run is told once, so the page keeps the last thing it heard. */
const listen = () => panel.evaluate('(() => { window.proof = { last: null }; window.mexericaSkyberga.host.onBar((now) => { if (now.saved) window.proof.last = now.saved }); return true })()')
const clear = () => panel.evaluate('window.proof.last = null')
const bar = async () => ({ saved: await panel.evaluate('window.proof.last') })
const words = () => panel.evaluate('document.body.innerText')

/** Says the name and waits for the bar to tell how it ended. */
async function repeat(name, limit = 90_000) {
  const began = Date.now()
  let seen = null
  await clear()
  await type(panel, name)
  await until('the end of ' + name, async () => {
    seen = (await bar())?.saved ?? null
    return seen?.name === name && seen.ending
  }, limit).catch(() => {})
  return { ending: seen?.ending ?? 'none', at: seen?.at, total: seen?.total, ms: Date.now() - began }
}
async function many(name, before, check) {
  let good = 0
  for (let round = 1; round <= ROUNDS; round++) {
    await before()
    const end = await repeat(name)
    await sleep(600)
    const wrong = end.ending === 'done' ? await check() : 'ended ' + end.ending
    if (!wrong) good++
    out('round', { name, round, ok: !wrong, wrong: wrong || undefined, ...end, ...(wrong && { session: await stateOf(app.page), words: (await words()).slice(0, 400) }) })
    if (wrong || round === 1) picture(name.replaceAll(' ', '-') + '-' + String(round))
    await sleep(1200)
  }
  out('result', { name, good, of: ROUNDS })
  if (good !== ROUNDS) failures.push(name)
}
const expect = (what, ok, more = {}) => {
  out('check', { what, ok: Boolean(ok), ...more })
  if (!ok) failures.push(what)
}

async function open(stack, first) {
  app = await openApp(stack)
  if (first) {
    await signIn(app.page, stack)
    device = await appDevice(stack)
    await fromScratch(app.page)
    await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de bancada')
    await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
    await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  }
  panel = await openBar(app)
  await listen()
  expect('bar open', await isOpen(app.page))
}

try {
  await new Promise((done) => site.listen(8080, '127.0.0.1', done))
  const stack = await startStack({
    backendStub: {
      preload: join(import.meta.dirname, '../cli-release-stub.ts'),
      env: {
        LINEAR_TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
        NUPHOS_TUNNEL_HEARTBEAT_MS: '5000',
        NUPHOS_TUNNEL_IDLE_TIMEOUT_MS: '15000',
      },
    },
  })
  await open(stack, true)
  picture('bar')

  // 1. Two apps, taught in one sentence.
  await type(panel, 'quando eu disser bom dia, abra a Calculadora e o Editor de Texto')
  await sleep(2500)
  picture('saved-card')
  expect('bom dia saved', (await saved())?.list?.some(({ name, steps }) => name === 'bom dia' && steps.length === 2), { words: (await words()).slice(0, 500) })
  await many('bom dia', () => close('Calculator', 'TextEdit'), () => (['Calculator', 'TextEdit'].every(runs) ? '' : 'an app is missing'))

  // 2. A site and three fields, done by the Agent and then kept.
  await close('Calculator', 'TextEdit')
  await sleep(3500)
  const field = (label, text) => ({ action: 'type', role: 'AXTextField', label, text })
  await agentDoes('Abra a ficha e preencha', [{ action: 'open_url', url: 'http://ficha.test:8080/' }], 'Abri a ficha.')
  await agentDoes('Agora escreva os dados', [field('Nome completo', 'Marina Prado'), field('Cidade', 'Recife'), field('Recado', 'Prefiro de manhã')], 'Preenchi a ficha.')
  await type(panel, 'salve isso como ficha')
  await sleep(2500)
  picture('this-card')
  expect('ficha saved', (await saved())?.list?.some(({ name, steps }) => name === 'ficha' && steps.length === 4), { list: (await saved())?.list, words: (await words()).slice(0, 500) })
  await many('ficha', async () => { typed.last = null; sh('open -a Finder') }, () => {
    const now = typed[typed.last] ?? {}
    return now[0] === 'Marina Prado' && now[1] === 'Recife' && now[2] === 'Prefiro de manhã' ? '' : JSON.stringify(now)
  })

  // 3. An app, its menu and a text.
  await close('TextEdit')
  await sleep(1000)
  const before = Date.now()
  await until('three minutes without requests', async () => Date.now() - before > 185_000, 200_000)
  await agentDoes('Comece uma nota no Editor de Texto', [{ action: 'open_app', app: 'TextEdit' }, { action: 'menu', menu: 'Arquivo > Novo' }, { action: 'type', role: 'AXTextArea', text: 'Lista do dia' }], 'Comecei a nota.')
  await type(panel, 'guarda isso como lista do dia')
  await sleep(2000)
  expect('lista saved', (await saved())?.list?.some(({ name, steps }) => name === 'lista do dia' && steps.length === 3), { list: (await saved())?.list?.map(({ name, steps }) => [name, steps.length]) })
  const note = () => sh('osascript -e \'tell application "System Events" to tell process "TextEdit" to get value of text area 1 of scroll area 1 of window 1\'')
  await many('lista do dia', () => close('TextEdit'), () => (note() === 'Lista do dia' ? '' : 'the note says: ' + note()))

  // 4. Stop in the middle, then continue.
  const long = 'quando eu disser passeio, abra a Calculadora, ' + Array(6).fill('role para baixo').join(', ') + ' e abra o Editor de Texto'
  await type(panel, long)
  await sleep(2000)
  expect('passeio saved', (await saved())?.list?.some(({ name, steps }) => name === 'passeio' && steps.length === 8))
  let stopped = 0
  for (let round = 1; round <= 5; round++) {
    await close('Calculator', 'TextEdit')
    await clear()
    await type(panel, 'passeio')
    await until('the second step', async () => ((await bar())?.saved?.at ?? 0) >= 2, 30_000).catch(() => {})
    await type(panel, 'pare')
    await sleep(500)
    const held = await bar()
    if (round === 1) picture('paused')
    await sleep(5000)
    const state = await stateOf(app.page)
    const still = (await bar())?.saved?.at === held?.saved?.at && !runs('TextEdit')
    await type(panel, 'continuar')
    await until('the end', async () => (await bar())?.saved?.ending, 60_000).catch(() => {})
    const ended = (await bar())?.saved?.ending
    const ok = state === 'paused_human' && still && ended === 'done' && runs('TextEdit')
    if (ok) stopped++
    out('round', { name: 'pare', round, ok, state, still, ended, at: held?.saved?.at })
    await sleep(1200)
  }
  out('result', { name: 'pare', good: stopped, of: 5 })
  if (stopped !== 5) failures.push('pare')

  // 5. A code is never kept, a command is no name, and a name that is gone goes to the Agent.
  await sleep(185_000)
  await agentDoes('Escreva o código', [{ action: 'open_url', url: 'http://ficha.test:8080/' }, field('Código', '482913')], 'Escrevi.')
  await type(panel, 'salve isso como entrada')
  await sleep(1500)
  picture('refused')
  expect('code refused', !(await saved())?.list?.some(({ name }) => name === 'entrada'), { card: (await saved())?.card, words: (await words()).slice(0, 400) })
  await type(panel, 'quando eu disser pare, abra a Calculadora')
  await sleep(1500)
  expect('command refused', !(await saved())?.list?.some(({ name }) => name === 'pare'), { card: (await saved())?.card?.kind })
  await type(panel, 'apague o pedido passeio')
  await sleep(1500)
  picture('removed')
  expect('removed', !(await saved())?.list?.some(({ name }) => name === 'passeio'))

  // 6. Closed and opened again, the request is there and runs. The file shows nothing of it.
  const files = sh('find / -type d -name "skyberga-saved-v1" 2>/dev/null | head -1')
  const inside = files ? sh('cat ' + JSON.stringify(files) + '/* | strings') : ''
  expect('file is sealed', files && !/Marina|Recife|ficha|bom dia/i.test(inside), { mode: sh('ls -la ' + JSON.stringify(files) + ' | tail -2 | cut -c1-10') })
  panel.close()
  await app.browser.close().catch(() => {})
  await quitApp()
  await open(stack, false)
  await close('Calculator', 'TextEdit')
  expect('still there', (await saved())?.list?.length === 3)
  expect('runs after opening again', (await repeat('bom dia')).ending === 'done' && runs('Calculator') && runs('TextEdit'))
  await app.page.evaluate(() => document.querySelector('[data-skyberga-entry]')?.click())
} catch (error) {
  out('interrupted', { message: String(error?.message ?? error).slice(0, 400), words: panel ? String(await words().catch(() => '')).slice(0, 400) : '' })
  picture('interrupted')
  failures.push('interrupted')
} finally {
  const log = join(artifacts, 'app.log')
  if (failures.length && existsSync(log)) writeFileSync(1, '\nAPP LOG\n' + readFileSync(log, 'utf8').slice(-8000) + '\n')
  out('summary', { failures })
  panel?.close()
  await app?.browser.close().catch(() => {})
  await quitApp().catch(() => {})
  site.close()
  await stopAll()
}
process.exit(failures.length ? 1 : 0)
