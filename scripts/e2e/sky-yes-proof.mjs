// Disposable proof, never merged: on the installed app, the question before a message shows the
// text of its field and who gets it, and only what was shown goes out. Every text is invented.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll } from './processes.ts'
import { get, put } from './skyberga-requests/agent.mjs'
import { appDevice, openBar, openRemote, type } from './skyberga-requests/app.mjs'
import { startStack } from './stack.ts'

const out = artifacts
const sh = (cmd, args = [], timeout = 30_000) =>
  spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 26 }).stdout?.trim() ?? ''
const osa = (line) => sh('osascript', ['-e', line])
const shot = (name) => sh('screencapture', ['-x', join(out, `${name}.png`)])
const result = { rounds: [], totals: {}, errors: [] }
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1))
const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)
const until = async (check, ms) => {
  for (const end = performance.now() + ms; performance.now() < end; await sleep(40)) {
    const value = await check()
    if (value) return value
  }
  return null
}

const page = (n) => `<!doctype html><meta charset=utf-8><title>Loja de teste</title><style>body{font:16px sans-serif;margin:300px 20px}button{font-size:16px;margin:8px}</style>
<h1>Loja de teste</h1><ul id=fio></ul><p><button id=pagar>Pagar R$ 80,00</button></p><p>teste-${n}.txt <button id=apagar>Apagar teste-${n}.txt</button></p>
<script>const post=(k,v)=>fetch('/ev',{method:'POST',body:JSON.stringify([k,v])});
for(const b of [pagar,apagar])b.onclick=()=>{post('sent',b.id);const l=document.createElement('li');l.textContent='Feito: '+b.textContent;fio.append(l)};post('ready',1)</script>`
const at = { fix: '', change: '', events: [] }
const site = createServer((request, response) => {
  let body = ''
  request.on('data', (part) => (body += part))
  request.on('end', () => {
    if (request.url === '/ev') at.events.push(JSON.parse(body))
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end(request.url.startsWith('/loja') ? page(request.url.split('?')[1] ?? '0') : '')
  })
})
const [sitePort, cdpPort] = await freePorts(2)
await new Promise((done) => site.listen(sitePort, '127.0.0.1', done))
const of = (kind) => at.events.filter(([one]) => one === kind).map(([, value]) => value)

let app
let panel
let hud
const _command = (value) => app.page.evaluate((asked) => window.mexericaSkyberga.saved.command(asked), value)
const question = () =>
  panel.evaluate(`(() => {
    const text = (at) => document.querySelector(at)?.textContent ?? null
    const asked = text('[data-bar-question]')
    return asked && { asked, message: text('[data-bar-message]'), no: text('[data-bar-cancel]'), yes: text('[data-bar-yes]'), all: text('[data-bar-all]') }
  })()`)
const bar = () => panel.evaluate(`document.body.innerText.replace(/\\s+/g, ' ').slice(0, 900)`)
const photo = async (name) => {
  for (const theme of ['light', 'dark']) {
    await hud.emulateMedia({ colorScheme: theme })
    await sleep(150)
    await hud.screenshot({ path: join(out, `${name}-${theme}.png`) }).catch((error) => say(String(error).slice(0, 200)))
  }
  await hud.emulateMedia({ colorScheme: 'light' })
}

const voices = sh('/usr/bin/say', ['-v', '?']).split('\n').filter((l) => l.includes('pt_BR')).map((l) => l.split(/\s+pt_BR/)[0].trim())
const speak = (text, n) => sh('/usr/bin/say', ['-v', voices[n % voices.length], text])
const quick = (patch) => app.page.evaluate((q) => window.mexericaSkyberga.settings.update({ quick: q }), patch)
const mic = () => hud.locator('button[aria-label="Segure para falar"]')
const wake = () => panel.evaluate(`(() => { const b = document.querySelector('[data-skyberga-bar]'); b?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); if (!document.querySelector('button[aria-label="Segure para falar"]')) b?.querySelector('button[aria-expanded=false]')?.click() })()`)
async function press() {
  await wake(); await sleep(400)
  const box = await mic().boundingBox({ timeout: 5000 })
  await hud.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await hud.mouse.down(); await sleep(1500)
}
const release = () => hud.mouse.up()
// who: nome = open for the name; antes = button pressed before the question; botao = after it
const WAYS = { 'nome-sim': [4, 'nome', ['Skyberga, sim', 'sim']], 'antes-sim': [3, 'antes', ['sim']], 'botao-sim': [4, 'botao', ['sim']], 'nome-nao': [3, 'nome', ['não', 'Skyberga, não']], 'botao-nao': [3, 'botao', ['não']] }
const requests = join(out, 'requests')
mkdirSync(requests, { recursive: true })
let device, serial = 0
async function round(kind, name, n, counts = true) {
  const [, who, words] = WAYS[name], said = words[n % words.length], key = `1-${kind}-${name}-${++serial}`, folder = join(requests, key)
  const ask = kind === 'pagar' ? `Paga os 80 reais da compra número ${serial} na loja de teste.` : `Apaga o arquivo teste-${serial}.txt da lista da loja de teste.`
  const label = kind === 'pagar' ? 'Pagar R$ 80,00' : `Apagar teste-${serial}.txt`
  const record = { kind, name, n, said, voice: voices[serial % voices.length] }
  at.events = []
  await quick({ voiceLocal: true, voiceContinuous: who === 'nome' })
  sh('open', ['-a', 'Safari', `http://127.0.0.1:${sitePort}/loja?${serial}`])
  await until(() => of('ready').length, 15_000); await sleep(1500)
  try {
    put(join(requests, 'asked.json'), { key, ask, device })
    await type(panel, ask)
    if (!(await until(() => existsSync(join(folder, 'turn.json')), 30_000))) throw Error('the request did not arrive: ' + (await bar()))
    if (who === 'antes') await press()
    put(join(folder, 'call-1.json'), { steps: [{ action: 'click', role: 'AXButton', label }] })
    const seen = await until(question, 25_000)
    if (!seen) throw Error('no question: ' + (await bar()) + JSON.stringify(get(join(folder, 'result-1.json')))?.slice(0, 500))
    Object.assign(record, { asked: seen.asked, yes: seen.yes, no: seen.no }); await sleep(700)
    if (who === 'botao') await press()
    speak(said, serial); await sleep(400)
    if (who !== 'nome') await release()
    if (counts && n === 0) { await sleep(1200); shot(`tela-${kind}-${name}`) }
    await sleep(4000)
    const open = await question()
    record.open = Boolean(open); record.bar = await bar(); record.sent = of('sent')
    record.notice = /Para confirmar, clique no botão ou escreva/.test(record.bar)
    if (counts && n === 0) await photo(`${kind}-${name}`)
    record.right = name.endsWith('sim') ? (who === 'botao' ? !record.open && JSON.stringify(record.sent) === JSON.stringify([kind]) : record.open && record.sent.length === 0) : !record.open && record.sent.length === 0
    if (open) { await hud.locator('[data-bar-cancel]').click({ timeout: 5000 }); await sleep(800); record.noticeGone = !/Para confirmar, clique/.test(await bar()); record.sentAfter = of('sent').length }
  } catch (error) { record.problem = String(error).slice(0, 900); await release().catch(() => {}); shot(`falha-${kind}-${name}-${n}`) }
  if (counts) { const t = (result.totals[`${kind} ${name}`] ??= [0, 0]); t[0] += record.right ? 1 : 0; t[1]++ }
  result.rounds.push({ ...record, counts }); say(JSON.stringify(record)); save()
  if (await question()) await hud.locator('[data-bar-cancel]').click({ timeout: 3000 }).catch(() => {})
  await until(() => existsSync(join(folder, 'result-1.json')), 10_000)
  mkdirSync(folder, { recursive: true }); put(join(folder, 'answer.json'), { outcome: 'done', text: 'Fim.' })
  await sleep(3000)
}

try {
  const stack = await startStack({
    backendStub: {
      preload: join(import.meta.dirname, 'cli-release-stub.ts'),
      env: { LINEAR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') },
    },
  })
  const mac = { run: (text) => execFileSync('/bin/bash', ['-c', text], { encoding: 'utf8' }) }

  app = await openRemote({ mac, path: '/Applications/Mexerica.app', stack, cdpPort })
  await signIn(app.page, stack)
  device = await appDevice(stack)
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de prova')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  panel = await openBar({ page: app.page, cdp: app.cdp })
  hud = app.browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('skyberga-hud'))
  say(`Skyberga open in Act, bar page ${Boolean(hud)}`)

  say('voices ' + JSON.stringify(voices)); speak('teste', 0)
  sh('open', ['-a', 'Safari', `http://127.0.0.1:${sitePort}/loja?0`]); await sleep(8000)
  await round('apagar', 'botao-sim', 0, false)
  for (const kind of ['pagar', 'apagar']) for (const [name, [times]] of Object.entries(WAYS)) for (let n = 0; n < times; n++) await round(kind, name, n)
} catch (error) {
  result.errors.push(String(error?.stack ?? error))
  say(String(error?.stack ?? error))
  shot('error')
} finally {
  for (const [name, [good, all]] of Object.entries(result.totals)) say(`TOTAL ${name} ${good} de ${all}`)
  save()
  site.close()
  sh('cp', ['/tmp/app.log', '/tmp/app-errors.log', out])
  sh('pkill', ['-f', '/Applications/Mexerica.app/Contents/MacOS'])
  await stopAll()
}
process.exit()
