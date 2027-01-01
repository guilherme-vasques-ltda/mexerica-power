// Disposable proof, never merged: on the installed app, Skyberga writes in a field and "desfaz" puts
// back what was there. The texts are invented, and the page or the app says what each field has.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { fromScratch, signIn } from './desktop-sign-in.ts'
import { artifacts, freePorts, stopAll } from './processes.ts'
import { appDevice, openBar, openRemote, type } from './skyberga-requests/app.mjs'
import { startStack } from './stack.ts'

const out = artifacts
const OFF = '/tmp/sem-leitura'
const sh = (cmd, args = [], timeout = 30_000) =>
  spawnSync(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 1 << 26 }).stdout?.trim() ?? ''
const osa = (line) => sh('osascript', ['-e', line])
const shot = (name) => sh('screencapture', ['-x', join(out, `${name}.png`)])
const result = { undo: [], limits: [], speed: [], errors: [] }
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1))
const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)

const FIELDS = ['Nome', 'Cidade', 'Bairro', 'Empresa', 'Cargo', 'Apelido']
const page = `<meta charset=utf-8><title>Ficha</title><style>body{font:15px sans-serif;margin:12px}label{display:block;margin:4px 0}</style>
<button onclick="pressed++">Conferir</button>
${FIELDS.map((n) => `<label>${n} <input data-f="${n}" size=40></label>`).join('')}
<label>Troca <input data-f="Troca" size=40 onfocus="this.select()"></label>
<label>Lista <input data-f="Lista" size=40 value="mensagem importante"></label>
<label>Recado <textarea data-f="Recado" rows=3 cols=50></textarea></label>
<div data-f="Corpo" role=textbox aria-multiline=true aria-label=Corpo contenteditable style="border:1px solid;width:420px;min-height:50px"></div>
<script>let pressed=0;const all=[...document.querySelectorAll('[data-f]')];const key=(e)=>'value' in e?'value':'innerText';
const tell=async()=>{const now=Object.fromEntries(all.map((e)=>[e.dataset.f,e[key(e)]]));now.pressed=pressed;
const set=await (await fetch('/now',{method:'POST',body:JSON.stringify(now)})).json();for(const e of all)if(e.dataset.f in set)e[key(e)]=set[e.dataset.f];if(set.jump)jump=set.jump;setTimeout(tell,40)};tell();
// As a page that takes the cursor elsewhere as soon as something is selected in this field.
let jump=null;setInterval(()=>{if(!jump)return;const e=all.find((x)=>x.dataset.f===jump.from);if(e.selectionStart===e.selectionEnd)return;const {wait}=jump;jump=null;const to=all.find((x)=>x.dataset.f==='Lista');setTimeout(()=>{to.focus();to.select()},wait)},5)</script>`
let now = {}
let wanted = {}
const site = createServer((request, response) => {
  if (request.url !== '/now') {
    response.setHeader('content-type', 'text/html; charset=utf-8')
    return response.end(request.url === '/' ? page : '')
  }
  let body = ''
  request.on('data', (part) => (body += part))
  request.on('end', () => {
    now = { ...JSON.parse(body), at: performance.now() }
    response.end(JSON.stringify(wanted))
    wanted = {}
  })
})
const [sitePort, cdpPort] = await freePorts(2)
await new Promise((done) => site.listen(sitePort, '127.0.0.1', done))

const until = async (check, ms) => {
  for (const end = performance.now() + ms; performance.now() < end; await sleep(40)) {
    const value = await check()
    if (value) return value
  }
  return null
}
const fill = async (values) => {
  wanted = values
  await until(() => Object.entries(values).every(([name, text]) => now[name] === text), 4000)
  await sleep(300)
}

let app
let panel
const bar = () => panel.evaluate(`document.body.innerText.replace(/\\s+/g, ' ').slice(-320)`)
const command = (value) => app.page.evaluate((asked) => window.mexericaSkyberga.saved.command(asked), value)
const ids = new Map()
/** Skyberga's own engine, with no AI: a saved request that writes. */
async function writes(name, steps) {
  if (!ids.has(name)) {
    const reply = await command({ type: 'save', name, steps: steps.map((step) => ({ step })) })
    const made = reply?.ok && reply.state.list.find((one) => one.name === name)

    if (!made) throw new Error(`not saved: ${name} ${JSON.stringify(reply)?.slice(0, 300)}`)
    ids.set(name, made.id)
  }
  const reply = await command({ type: 'run', id: ids.get(name) })

  return reply?.ok ? null : JSON.stringify(reply)
}
const step = (label, text) => ({
  action: 'type',
  role: label === 'Corpo' || label === 'Recado' ? 'AXTextArea' : 'AXTextField',
  label,
  text,
})
const textEdit = () => osa('tell application "System Events" to tell process "TextEdit" to get value of text area 1 of scroll area 1 of window 1')

async function round(where, name, before, steps, read) {
  const record = { where, name, before }
  record.refused = await writes(name, steps)
  record.after = await until(async () => {
    const text = await read()
    return text !== before && text
  }, 15_000)
  await sleep(900)
  record.after = await read()
  record.wrote = record.after !== before
  const began = performance.now()
  await type(panel, 'desfaz')
  const back = await until(async () => (await read()) === before, 8000)
  record.ms = Math.round(performance.now() - began)
  await sleep(500)
  record.bar = await bar()
  record.back = (await read()) === before
  record.now = record.back ? undefined : await read()
  record.right = Boolean(record.wrote && back && record.back)
  result.undo.push(record)
  say(JSON.stringify(record))
  if (!record.right) shot(`undo-${result.undo.length}`)
  save()
  await sleep(1200)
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
  say('Skyberga open in Act')

  // Before Skyberga writes anything, "desfaz" is still the undo of the app in front.
  const file = join(out, 'carta.txt')
  writeFileSync(file, 'Oi, José.')
  sh('open', ['-a', 'TextEdit', file])
  await sleep(5000)
  osa('tell application "System Events" to keystroke "abc"')
  await sleep(1500)
  const typed = textEdit()
  await type(panel, 'desfaz')
  await sleep(2500)
  result.limits.push({ case: 'nothing of Skyberga: the app undoes', typed, now: textEdit(), bar: await bar() })
  say(JSON.stringify(result.limits.at(-1)))

  for (const [name, text] of [['carta um', 'Até amanhã, Ana.'], ['carta dois', 'Abraço, João 👩‍👩‍👧.']])
    await round('TextEdit', name, textEdit(), [{ action: 'type', role: 'AXTextArea', text }], textEdit)
  osa('tell application "System Events" to keystroke "a" using command down')
  await sleep(500)
  await round('TextEdit', 'carta nova', textEdit(), [{ action: 'type', role: 'AXTextArea', text: 'Prezada Carla, 👩‍👩‍👦.' }], textEdit)
  shot('textedit')

  for (const browser of ['Safari', 'Google Chrome']) {
    sh('open', browser === 'Safari'
      ? ['-a', browser, `http://127.0.0.1:${sitePort}/`]
      : ['-na', browser, '--args', '--no-first-run', '--no-default-browser-check', `http://127.0.0.1:${sitePort}/`])
    now = {}
    await until(() => now.at, 30_000)
    await sleep(6000)
    sh('open', ['-a', browser])
    await sleep(1000)
    for (const [label, before, text] of [
      ['Nome', 'Ana Souza', 'Bia Lima'],
      ['Apelido', '', 'Aninha'],
      ['Recado', 'Oi, Ana.\nAté amanhã.', 'Oi, Bia. Até sexta, às 9h.'],
      ['Corpo', 'Segue o orçamento 👩‍👩‍👧.', 'Segue a proposta.'],
      ['Troca', 'Ana Souza 👩‍👩‍👧', 'Bia Lima'],
    ]) {
      await fill({ [label]: before })
      await round(browser, `${label} ${browser}`.toLowerCase(), before, [step(label, text)], () => now[label])
    }

    // Two fields in one request go back one at a time, the last one first.
    await fill({ Nome: 'Ana', Cidade: 'Recife' })
    await writes(`dois campos ${browser}`.toLowerCase(), [step('Nome', 'Caio'), step('Cidade', 'Olinda')])
    await until(() => now.Cidade !== 'Recife', 15_000)
    await sleep(900)
    const two = { case: `two fields, ${browser}`, wrote: [now.Nome, now.Cidade] }
    await type(panel, 'desfaz')
    await sleep(2500)
    two.first = [now.Nome, now.Cidade]
    await type(panel, 'desfaz')
    await sleep(2500)
    two.second = [now.Nome, now.Cidade]
    two.right = two.second.join() === 'Ana,Recife' && two.first[1] === 'Recife' && two.first[0] === two.wrote[0]
    // What the person changed stays, and the bar says so.
    await fill({ Cidade: 'Recife' })
    await writes(`cidade ${browser}`.toLowerCase(), [step('Cidade', 'Natal')])
    await until(() => now.Cidade !== 'Recife', 15_000)
    await sleep(900)
    const mine = `${now.Cidade} e Caruaru`
    await fill({ Cidade: mine })
    await type(panel, 'desfaz')
    await sleep(2500)
    const kept = { case: `the person changed it, ${browser}`, right: now.Cidade === mine, now: now.Cidade, bar: await bar() }
    // After a button, nothing is put back: it may have sent the text.
    await fill({ Bairro: 'Centro' })
    await writes(`bairro ${browser}`.toLowerCase(), [
      step('Bairro', 'Jardim'),
      { action: 'click', role: 'AXButton', label: 'Conferir' },
    ])
    await until(() => now.pressed, 15_000)
    await sleep(900)
    const sent = now.Bairro
    await type(panel, 'desfaz')
    await sleep(2500)
    const after = { case: `after a button, ${browser}`, pressed: now.pressed, right: sent !== 'Centro' && now.Bairro === sent, now: now.Bairro, bar: await bar() }
    result.limits.push(two, kept, after)
    for (const one of [two, kept, after]) say(JSON.stringify(one))
    shot(browser)
    save()

    // The page takes the cursor to another field between the choice and the writing.
    for (const from of ['Nome', 'Troca'])
      for (const wait of [0, 50, 50, 80, 100, 120, 140, 160, 200]) {
        await fill({ [from]: 'Ana Souza', Lista: 'mensagem importante' })
        await writes(`pulo ${from} ${browser}`.toLowerCase(), [step(from, 'Bia Lima')])
        await until(() => now[from] !== 'Ana Souza', 15_000)
        await sleep(900)
        const wrote = now[from]
        wanted = { jump: { from, wait } }
        await sleep(300)
        await type(panel, 'desfaz')
        await sleep(3000)
        const said = await bar()
        const done = said.includes('Devolvi o texto')
        const jumped = { case: `the cursor leaves after ${wait} ms, ${from}, ${browser}`, wrote, now: now[from], list: now.Lista, done }
        jumped.right = now.Lista === 'mensagem importante' && (done ? now[from] === 'Ana Souza' : true) && [wrote, 'Ana Souza'].includes(now[from])
        jumped.bar = said
        result.limits.push(jumped)
        say(JSON.stringify(jumped))
        save()
      }

    // The same request of six fields, with and without the readings, in turns.
    const six = FIELDS.map((label) => step(label, `${label} novo`))
    for (let turn = 0; turn < 20; turn++) {
      const arm = ['both', 'none'][turn % 2]
      rmSync(OFF, { force: true })
      rmSync('/tmp/so-antes', { force: true })
      if (arm === 'none') writeFileSync(OFF, '')
      if (arm === 'before only') writeFileSync('/tmp/so-antes', '')
      await fill(Object.fromEntries(FIELDS.map((label) => [label, 'x'])))
      writeFileSync('/tmp/undo-times.log', '')
      const began = performance.now()
      await writes(`seis ${browser}`.toLowerCase(), six)
      const done = await until(() => now.Apelido !== 'x' && now.at, 40_000)
      await sleep(600)
      const parts = {}
      for (const line of readFileSync('/tmp/undo-times.log', 'utf8').split('\n').filter(Boolean)) {
        const [what, ms] = line.split(' ')
        ;(parts[what] ??= []).push(Number(ms))
      }
      result.speed.push({ browser, turn, arm, ms: done && Math.round(done - began), filled: FIELDS.every((label) => now[label].includes('novo')), parts })
      say(JSON.stringify(result.speed.at(-1)))
      save()
      await sleep(1000)
    }
    rmSync('/tmp/so-antes', { force: true })
    rmSync(OFF, { force: true })
    sh('pkill', ['-x', browser])
    await sleep(1500)
  }
  // No helper is left waiting once the session ends.
  const helpers = () => sh('pgrep', ['-f', 'skyberga-executor --field']).split('\n').filter(Boolean).length
  const waiting = { case: 'helpers waiting', on: helpers() }
  await type(panel, 'encerrar')
  await sleep(2500)
  waiting.off = helpers()
  waiting.right = waiting.on === 1 && waiting.off === 0
  result.limits.push(waiting)
  say(JSON.stringify(waiting))
} catch (error) {
  result.errors.push(String(error?.stack ?? error))
  say(String(error?.stack ?? error))
  shot('error')
} finally {
  say(`${result.undo.filter((one) => one.right).length} of ${result.undo.length} put back`)
  save()
  site.close()
  sh('cp', ['/tmp/app.log', '/tmp/app-errors.log', out])
  sh('pkill', ['-f', '/Applications/Mexerica.app/Contents/MacOS'])
  await stopAll()
}
process.exit()
