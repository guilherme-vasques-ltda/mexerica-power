// Disposable proof, never merged: on the installed app, the question before a message shows the
// text of its field and who gets it, and only what was shown goes out. Every text is invented.
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll } from './processes.ts'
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

const page = (area) => `<!doctype html><meta charset=utf-8><title>Bia</title><style>body{font:16px sans-serif;margin:300px 20px}input,textarea{width:420px}</style>
<h1>Bia</h1><ul id=fio></ul><p><label>Mensagem ${area ? '<textarea id=msg rows=5></textarea>' : '<input id=msg>'}</label> <button id=vai>Enviar</button></p>
<script>const post=(k,v)=>fetch('/ev',{method:'POST',body:JSON.stringify([k,v])});
vai.onclick=()=>{if(!msg.value)return;post('sent',msg.value);const l=document.createElement('li');l.textContent=msg.value;fio.append(l);msg.value=''};
msg.onkeydown=(e)=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();vai.click()}};
let fix='',done='';fetch('/fix').then(async(r)=>fix=await r.text());let t;msg.oninput=()=>{clearTimeout(t);if(fix)t=setTimeout(()=>{msg.value=fix},250)};
setInterval(async()=>{const x=await(await fetch('/change')).text();if(x&&x!==done&&msg.value){done=x;msg.value=x;post('changed',x)}},150);post('ready',innerWidth)</script>`
const at = { fix: '', change: '', events: [] }
const site = createServer((request, response) => {
  let body = ''
  request.on('data', (part) => (body += part))
  request.on('end', () => {
    if (request.url === '/ev') at.events.push(JSON.parse(body))
    response.setHeader('content-type', 'text/html; charset=utf-8')
    response.end({ '/ev': '', '/fix': at.fix, '/change': at.change, '/linha': page(false), '/area': page(true) }[request.url.split('?')[0]] ?? '')
  })
})
const [sitePort, cdpPort] = await freePorts(2)
await new Promise((done) => site.listen(sitePort, '127.0.0.1', done))
const of = (kind) => at.events.filter(([one]) => one === kind).map(([, value]) => value)

let app
let panel
let hud
const command = (value) => app.page.evaluate((asked) => window.mexericaSkyberga.saved.command(asked), value)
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
const CASES = { 'nome-sim': [8, 'nome', ['Skyberga, sim', 'sim']], 'antes-sim': [4, 'antes', ['sim']], 'botao-sim': [8, 'botao', ['sim']], 'nome-nao': [4, 'nome', ['Skyberga, não', 'não']], 'botao-nao': [4, 'botao', ['não']] }
async function round(name, n, counts = true) {
  const [, who, words] = CASES[name], said = words[n % words.length], text = `Oi, Bia! Número ${n}`
  const record = { name, n, said, voice: voices[n % voices.length] }
  Object.assign(at, { fix: '', change: '', events: [] })
  await quick({ voiceLocal: true, voiceContinuous: who === 'nome' })
  sh('open', ['-a', 'Safari', `http://127.0.0.1:${sitePort}/linha?${name}${n}`])
  await until(() => of('ready').length, 15_000); await sleep(1500)
  const title = `recado da ${['praia', 'serra', 'feira', 'escola', 'loja', 'obra', 'oficina', 'festa', 'viagem', 'horta'][n % 10]}`
  const steps = [{ action: 'type', role: 'AXTextField', label: 'Mensagem', text }, { action: 'send', what: 'message', role: 'AXButton', label: 'Enviar', to: 'Bia' }]
  const made = await command({ type: 'save', name: title, steps: steps.map((step) => ({ step })) })
  const id = made?.ok && made.state.list.find((one) => one.name === title)?.id
  try {
    if (!id) throw Error('not saved ' + JSON.stringify(made)?.slice(0, 300))
    if (who === 'antes') await press()
    const ran = await command({ type: 'run', id })
    if (!ran?.ok) throw Error(JSON.stringify(ran)?.slice(0, 300))
    const seen = await until(question, 25_000)
    if (!seen) throw Error('no question: ' + (await bar()))
    record.asked = seen.asked; await sleep(700)
    if (who === 'botao') await press()
    speak(said, n); await sleep(400)
    if (who !== 'nome') await release()
    if (counts && n <= 1) { await sleep(1200); shot(`tela-${name}-${n}`) }
    await sleep(4000)
    const open = await question()
    record.open = Boolean(open); record.bar = await bar(); record.sent = of('sent')
    record.notice = /Para confirmar, clique no botão ou escreva/.test(record.bar)
    if (counts && n <= 1) await photo(`${name}-${n}`)
    record.right = name.endsWith('sim') ? (who === 'botao' ? !record.open && record.sent.length === 1 : record.open && record.sent.length === 0 && record.notice) : !record.open && record.sent.length === 0
    if (open) { await hud.locator('[data-bar-cancel]').click({ timeout: 5000 }); await sleep(800); record.noticeGone = !/Para confirmar, clique/.test(await bar()); record.sentAfter = of('sent').length }
  } catch (error) { record.problem = String(error).slice(0, 400); await release().catch(() => {}); shot(`falha-${name}-${n}`) }
  if (counts) { const t = (result.totals[name] ??= [0, 0]); t[0] += record.right ? 1 : 0; t[1]++ }
  result.rounds.push({ ...record, counts }); say(JSON.stringify(record)); save()
  if (id) await command({ type: 'remove', id })
  if (await question()) await hud.locator('[data-bar-cancel]').click({ timeout: 3000 }).catch(() => {})
  await sleep(600)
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
  await appDevice(stack)
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de prova')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  panel = await openBar({ page: app.page, cdp: app.cdp })
  hud = app.browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('skyberga-hud'))
  say(`Skyberga open in Act, bar page ${Boolean(hud)}`)

  say('voices ' + JSON.stringify(voices)); speak('teste', 0)
  sh('open', ['-a', 'Safari', `http://127.0.0.1:${sitePort}/linha`]); await sleep(8000)
  await round('botao-sim', 0, false)
  for (const [name, [times]] of Object.entries(CASES)) for (let n = 0; n < times; n++) await round(name, n)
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
