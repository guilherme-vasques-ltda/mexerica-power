// Disposable proof, never merged: chooses by number on the installed app and checks what got the
// click. The number of each control comes from what the app drew, its place from macOS.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
const key = (code) => sh('osascript', ['-e', `tell application "System Events" to key code ${code}`])
const shot = (name) => sh('screencapture', ['-x', join(out, `${name}.png`)])
const result = { choices: [], safety: [], apps: [], errors: [] }
const save = () => writeFileSync(join(out, 'result.json'), JSON.stringify(result, null, 1))
const say = (line) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`)

// The page: buttons that tell this script when they are pressed.
const hits = []
let shift = 0
const style = `<meta charset="utf-8"><style>body{font:14px sans-serif;margin:24px}button{width:90px;height:30px;margin:14px 34px 14px 0}</style>`
const approved = `<meta charset="utf-8"><style>body{margin:0;font:13px -apple-system,sans-serif}.app{display:flex}nav{width:130px;background:#f2f2f4;padding:12px;min-height:360px}nav a{display:block;margin:0 0 14px 14px;color:#222;text-decoration:none}main{flex:1}header,section,footer{display:flex;justify-content:space-between;align-items:center;padding:8px 20px;border-bottom:1px solid #eee}section div{width:220px}button{padding:4px 12px;border:1px solid #ccc;border-radius:6px;background:#fff}.mail{padding:20px}</style>`
const grid = (count) =>
  Array.from({ length: count }, (_, i) => `<button onclick="hit('Item ${i + 1}')">Item ${i + 1}</button>`).join('')
const script = `<script>const hit=(n)=>fetch('/hit?n='+encodeURIComponent(n))</script>`
const pages = {
  '/grid': `<title>Grade</title>${style}${script}<div style="width:760px">${grid(40)}</div>`,
  '/small': `<title>Pedidos</title>${style}${script}<div style="width:600px">${grid(8)}</div>`,
  '/money': `<title>Correio</title>${style}${script}<p>${['Enviar', 'Apagar', 'Pagar R$ 48,00'].map((n) => `<button style="width:140px" onclick="hit('${n}')">${n}</button>`).join('')}</p>`,
  '/cards': `<title>Cartoes</title>${style}<div id="rows"></div><script>let last=-1;
  const draw=(by)=>{const n=by%2?['Bruno','Ana']:['Ana','Bruno'];document.getElementById('rows').innerHTML=n.map((x)=>'<div style="height:110px">'+x+'<br><button onclick="fetch(\\'/hit?n=Apagar '+x+'\\')">Apagar</button></div>').join('')};
  setInterval(async()=>{const by=+(await (await fetch('/shift')).text());if(by!==last){last=by;draw(by)}},30)</script>`,
  '/pedidos': `<title>Vendas</title>${approved}<div class="app"><nav><a href="#a">Pedidos</a><a href="#b">Clientes</a><a href="#c">Produtos</a></nav><main><header><b>Pedidos</b><input placeholder="Buscar pedido"></header>${[['Ana Souza','4821','180'],['Bruno Lima','4822','96'],['Carla Dias','4823','240'],['Diego Rocha','4824','75'],['Elisa Melo','4825','312']].map(([n,p,v])=>`<section><div><b>${n}</b><br>Pedido ${p}</div><span>R$ ${v},00</span><button onclick="document.querySelector('main').innerHTML='<header><b>Pedido aberto: ${n}</b></header>'">Abrir</button></section>`).join('')}<footer><span>38 pedidos</span><button>Novo pedido</button></footer></main></div>`,
  '/mail': `<title>Correio</title>${approved}<div class="mail"><p><button>Enviar</button> <button>Anexar</button> <button>Fonte</button> <button>Apagar</button></p><p><label>Para: <input value="Ana Souza"></label></p><p><label>Assunto: <input value="Orçamento de março"></label></p><p>Oi, Ana. Segue o orçamento da oficina de cerâmica.</p></div>`,
  '/stay': `<title>Pousada Serra Azul</title>${approved}<div class="mail"><h3>Pousada Serra Azul</h3><p><b>Quarto casal, 2 noites</b><br>12 a 14 de março</p><p><button>Voltar</button> <button>Pagar R$ 480,00</button></p></div>`,
  '/lone': `<title>Foto</title>${approved}<div class="mail"><p><b>Férias de março</b></p><p><button>Apagar</button></p></div>`,
  '/bare': `<title>Barra</title>${approved}<div class="mail"><p><button>Apagar</button></p></div>`,
  '/rows': `<title>Lista</title>${style}<div id="rows"></div><script>let last=-1;const names=['Ana','Bruno','Carla','Diego','Elisa','Fabio','Gabi','Heitor','Ines','Joao','Lia','Marina','Nuno','Olga','Paulo','Rui','Sara','Tiago'];
  const draw=(by)=>{document.getElementById('rows').innerHTML=names.slice(by,by+6).map((n)=>'<div style="height:52px">'+n+' <button onclick="fetch(\\'/hit?n=Abrir '+n+'\\')">Abrir</button></div>').join('')};
  setInterval(async()=>{const by=+(await (await fetch('/shift')).text());if(by!==last){last=by;draw(by)}},30)</script>`,
}
const site = createServer((request, response) => {
  const url = new URL(request.url, 'http://x')

  if (url.pathname === '/hit') hits.push(url.searchParams.get('n'))
  response.setHeader('content-type', 'text/html; charset=utf-8')
  response.end(url.pathname === '/shift' ? String(shift) : (pages[url.pathname] ?? 'ok'))
})
const [sitePort, cdpPort] = await freePorts(2)
await new Promise((done) => site.listen(sitePort, '127.0.0.1', done))
const address = (path) => `http://127.0.0.1:${sitePort}${path}`

const drawn = () =>
  (existsSync('/tmp/overlay.log') ? readFileSync('/tmp/overlay.log', 'utf8') : '')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const at = line.indexOf(' ')

      return { at: Number(line.slice(0, at)), numbers: JSON.parse(line.slice(at + 1)).numbers }
    })
const pidOf = (process) => sh('pgrep', ['-x', process]).split('\n')[0]
const controls = (name) => JSON.parse(sh(process.env.LISTER, [pidOf(name)]) || '{"items":[]}')
const gap = (badge, item) => {
  const x = badge.x + badge.width / 2
  const y = badge.y + badge.height / 2

  return Math.hypot(
    Math.max(item.x - x, 0, x - item.x - item.w),
    Math.max(item.y - y, 0, y - item.y - item.h),
  )
}
/** The control each badge sits by, by what macOS says is there. */
const under = (badge, items) =>
  items.filter((item) => item.name).toSorted((a, b) => gap(badge, a) - gap(badge, b))[0]

let panel
const front = async (app) => {
  sh('open', ['-a', app])
  await sleep(900)
}
const words = () =>
  panel.evaluate(`document.querySelector('[data-skyberga-bar]')?.innerText ?? ''`)

/** Asks for the numbers and waits for the drawing. */
async function show(say = 'mostre os números') {
  await type(panel, '')
  await panel.evaluate(`(() => {
    const input = document.querySelector('input[type=text]:not([data-numbers-input])')
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(say)})
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })()`)
  await sleep(200)
  const before = drawn().length
  const began = Date.now() / 1000
  await panel.evaluate(
    `document.querySelector('input[type=text]:not([data-numbers-input])').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`,
  )
  for (const end = Date.now() + 8000; Date.now() < end; await sleep(100)) {
    const next = drawn().slice(before).find(({ numbers }) => numbers.length)

    if (next) return { badges: next.numbers, ms: Math.round((next.at - began) * 1000) }
  }

  return { badges: [], ms: null, bar: await words() }
}
const hide = async () => {
  await type(panel, 'esconda os números')
  await sleep(500)
}
/** The badge of a control, going to the next thirty when it is not among these. */
async function find(process, name) {
  let shown = await show()
  const items = controls(process).items

  for (let page = 0; page < 3; page++) {
    const badge = shown.badges.find((one) => under(one, items)?.name === name)

    if (badge) return { ...shown, badge }
    const before = drawn().length
    await type(panel, 'próximos')
    await sleep(700)
    const next = drawn().slice(before).find(({ numbers }) => numbers.length)
    if (!next) break
    shown = { ...shown, badges: next.numbers }
  }

  return { ...shown, badge: undefined }
}

async function choose(process, name, wording, check) {
  const found = await find(process, name)
  const record = { app: process, wanted: name, number: found.badge?.text, ms: found.ms }

  if (!found.badge) {
    record.problem = `no number (${found.badges.length} drawn) ${found.bar ?? ''}`
    await hide()
  } else {
    hits.length = 0
    await type(panel, wording(Number(found.badge.text)))
    await sleep(2500)
    record.got = await check()
    record.right = record.got.length === 1 && record.got[0] === name
    record.wrong = record.got.some((one) => one !== name)
    record.bar = await words()
    record.gone = drawn().at(-1)?.numbers.length === 0
  }
  result.choices.push(record)
  say(JSON.stringify(record))
  save()
}

const UNITS = ['zero', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove']
const SAID = [
  (n) => `clique no ${n}`,
  (n) => String(n),
  (n) => `aperte o ${n}`,
  (n) => (n < 10 ? `clique no ${UNITS[n]}` : `clique no número ${n}`),
]

try {
  const stack = await startStack({
    backendStub: {
      preload: join(import.meta.dirname, 'cli-release-stub.ts'),
      env: { LINEAR_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString('base64') },
    },
  })
  const mac = { run: (text) => execFileSync('/bin/bash', ['-c', text], { encoding: 'utf8' }) }
  const app = await openRemote({ mac, path: '/Applications/Mexerica.app', stack, cdpPort })

  await signIn(app.page, stack)
  await appDevice(stack)
  await fromScratch(app.page)
  await app.page.getByRole('textbox', { name: 'Nome do Agente' }).fill('Agente de prova')
  await app.page.getByRole('button', { name: 'Criar', exact: true }).click()
  await app.page.locator('[contenteditable=true]:visible').first().waitFor()
  panel = await openBar({ page: app.page, cdp: app.cdp })
  say('Skyberga open in Act')
  const targets = (await (await fetch(`${app.cdp}/json/list`)).json())
  const hud = app.browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().includes('skyberga-hud'))
  const barShot = async (name) => {
    await hud?.screenshot({ path: join(out, `bar-${name}.png`) }).catch(() => {})
  }
  say(`panel targets ${targets.length}, page ${Boolean(hud)}`)
  const pressed = async () => [...hits]

  // 18 choices in Safari, 6 in Chrome, 6 in the Calculator.
  sh('open', ['-a', 'Safari', address('/grid')])
  await sleep(6000)
  await front('Safari')
  const first = await show()
  result.safety.push({ case: 'first numbers', ms: first.ms, count: first.badges.length, bar: first.bar })
  const second = await show()
  result.safety.push({ case: 'asked again', ms: second.ms, count: second.badges.length, bar: second.bar })
  await barShot('numbers')
  shot('safari-numbers')
  await type(panel, 'próximos')
  await sleep(900)
  await barShot('next')
  shot('safari-next')
  await type(panel, 'clique no 99')
  await sleep(700)
  result.safety.push({ case: 'number that is not there', bar: await words(), hits: [...hits] })
  await barShot('missing')
  key(53)
  await sleep(700)
  result.safety.push({ case: 'Esc once', gone: drawn().at(-1)?.numbers.length === 0, first: first.ms })
  await show()
  await hide()
  result.safety.push({ case: 'esconda os números', gone: drawn().at(-1)?.numbers.length === 0 })
  save()
  for (const [at, item] of [1, 2, 3, 5, 7, 9, 12, 14, 16, 18, 21, 23, 27, 30, 33, 35, 38, 40].entries())
    await choose('Safari', `Item ${item}`, SAID[at % 4], pressed)

  sh('open', ['-na', 'Google Chrome', '--args', '--no-first-run', '--no-default-browser-check', address('/small')])
  await sleep(7000)
  await front('Google Chrome')
  const warm = await show()
  shot('chrome-numbers')
  result.safety.push({ case: 'first reading of Chrome', ms: warm.ms })
  await hide()
  for (const [at, item] of [1, 2, 4, 5, 7, 8].entries())
    await choose('Google Chrome', `Item ${item}`, SAID[at % 4], pressed)

  sh('open', ['-a', 'Calculator'])
  await sleep(3000)
  await front('Calculator')
  shot('calculator')
  for (const [at, digit] of ['7', '3', '9', '1', '4', '6'].entries()) {
    await front('Calculator')
    key(53)
    await sleep(300)
    await choose('Calculator', digit, SAID[at % 4], async () => {
      sh('osascript', ['-e', 'tell application "System Events" to keystroke "c" using command down'])
      await sleep(400)
      const value = sh('pbpaste')

      sh('/bin/bash', ['-c', 'printf "" | pbcopy'])

      return value ? [value] : []
    })
  }

  // The list moves right before the number is said: never the click of another row.
  sh('open', ['-a', 'Safari', address('/rows')])
  await sleep(4000)
  await front('Safari')
  for (let round = 0; round < 6; round++) {
    shift = round
    await sleep(900)
    const shown = await show()
    const items = controls('Safari').items
    const abrir = shown.badges.filter((one) => under(one, items)?.name === 'Abrir')
    const badge = abrir[2]
    if (!badge) {
      result.safety.push({ case: 'moved list', problem: 'no number', bar: shown.bar })
      continue
    }
    const meant = `Abrir ${['Ana', 'Bruno', 'Carla', 'Diego', 'Elisa', 'Fabio', 'Gabi', 'Heitor', 'Ines', 'Joao', 'Lia', 'Marina'][round + 2]}`
    hits.length = 0
    shift = round + 1
    await sleep([40, 90, 160, 300, 700, 1600][round])
    await type(panel, `clique no ${badge.text}`)
    await sleep(3000)
    const moved = { case: 'moved list', wait: [40, 90, 160, 300, 700, 1600][round], meant, hits: [...hits], bar: await words() }
    result.safety.push(moved)
    say(JSON.stringify(moved))
    await hide()
    save()
  }

  // A card changes owner, before the number is said and while the question is up.
  shift = 0
  sh('open', ['-a', 'Safari', address('/cards')])
  await sleep(4000)
  await front('Safari')
  for (const moment of ['before', 'asking']) {
    shift = 0
    await sleep(900)
    const shown = await show()
    const items = controls('Safari').items
    const badge = shown.badges.filter((one) => under(one, items)?.name === 'Apagar')[0]
    const record = { case: `card swapped ${moment}`, number: badge?.text }
    hits.length = 0
    if (badge) {
      if (moment === 'before') {
        shift = 1
        await sleep(1000)
      }
      await type(panel, `clique no ${badge.text}`)
      await sleep(2000)
      record.question = await words()
      if (moment === 'asking') {
        shift = 1
        await sleep(1500)
      }
      await type(panel, 'sim')
      await sleep(3000)
      record.hits = [...hits]
    }
    result.safety.push(record)
    say(JSON.stringify(record))
    await hide()
    save()
  }

  // Send, delete and pay ask first.
  sh('open', ['-a', 'Safari', address('/money')])
  await sleep(4000)
  await front('Safari')
  for (const name of ['Enviar', 'Apagar', 'Pagar R$ 48,00'])
    for (const answer of ['não', 'sim']) {
      await front('Safari')
      const found = await find('Safari', name)
      const record = { case: `asks: ${name}, ${answer}`, number: found.badge?.text }
      hits.length = 0
      if (found.badge) {
        await type(panel, `clique no ${found.badge.text}`)
        await sleep(2500)
        record.question = await words()
        record.beforeAnswer = [...hits]
        await barShot(`ask-${name.split(' ')[0]}`)
        shot(`ask-${name.split(' ')[0]}`)
        await type(panel, answer)
        await sleep(2500)
        record.after = [...hits]
      }
      result.safety.push(record)
      say(JSON.stringify(record))
      save()
    }

  // The approved screens, in both themes, with the bar closed as they show it.
  const dark = (on) =>
    sh('osascript', ['-e', `tell application "System Events" to tell appearance preferences to set dark mode to ${on}`])
  const button = (name) => hud.getByRole('button', { name, exact: true })
  const both = async (name) => {
    await barShot(name)
    shot(name)
  }
  const numberOf = async (label) => {
    const badges = drawn().at(-1)?.numbers ?? []
    const items = controls('Google Chrome').items
    return badges.find((one) => under(one, items)?.name === label)?.text
  }
  const write = async (text) => {
    await hud.locator('[data-numbers-input]').fill(text)
    await hud.locator('[data-numbers-input]').press('Enter')
  }
  const chrome = async (path) => {
    sh('pkill', ['-f', 'user-data-dir=/tmp/app-chrome'])
    await sleep(800)
    sh('open', ['-na', 'Google Chrome', '--args', '--user-data-dir=/tmp/app-chrome', '--no-first-run', '--no-default-browser-check', '--window-size=760,460', '--window-position=130,280', `--app=${address(path)}`])
    await sleep(6000)
  }
  sh('pkill', ['-x', 'Google Chrome'])
  sh('pkill', ['-x', 'Safari'])
  sh('pkill', ['-x', 'Calculator'])
  for (const theme of ['light', 'dark']) {
    const record = { case: `screens ${theme}` }
    try {
      dark(theme === 'dark')
      await hud.emulateMedia({ colorScheme: theme })
      await button('Esconder números Esc').click({ timeout: 1500 }).catch(() => {})
      await chrome('/pedidos')
      await button('Mostrar menos').click({ timeout: 4000 }).catch(() => {})
      await button('Entendi').click({ timeout: 1500 }).catch(() => {})
      await sleep(500)
      await both(`s-${theme}-1-idle`)
      await button('Mostrar números').click({ timeout: 4000 })
      await sleep(3500)
      record.count = drawn().at(-1)?.numbers.length
      await both(`s-${theme}-2-numbers`)
      await write('40')
      await sleep(900)
      await both(`s-${theme}-7-missing`)
      record.abrir = await numberOf('Abrir')
      if (record.abrir) {
        await write(`clique no ${record.abrir}`)
        await sleep(3000)
        await both(`s-${theme}-3-clicked`)
      }
      await button('Esconder números Esc').click({ timeout: 1500 }).catch(() => {})
      for (const [path, label, key] of [['/mail', 'Enviar', '6-send'], ['/stay', 'Pagar R$ 480,00', '6-pay']]) {
        await chrome(path)
        await button('Mostrar números').click({ timeout: 4000 })
        await sleep(3500)
        const n = await numberOf(label)
        record[label] = n ?? controls('Google Chrome').items.map((one) => one.name).join('|')
        if (!n) continue
        await write(`clique no ${n}`)
        await sleep(2500)
        await both(`s-${theme}-${key}`)
        await hud.locator('[data-bar-cancel]').click({ timeout: 4000 })
        await sleep(1500)
        await button('Encerrar sessão').isVisible().catch(() => {})
        await sleep(1500)
      }
    } catch (error) {
      record.problem = String(error).slice(0, 400)
      await both(`s-${theme}-problem`)
    }
    result.safety.push(record)
    say(JSON.stringify(record))
    save()
  }
  dark(false)
  await hud.emulateMedia({ colorScheme: 'light' })
  // A lone delete: with a name above it, and with nothing to name.
  for (const path of ['/lone', '/bare']) {
    const record = { case: `lone delete ${path}` }
    try {
      await button('Esconder números Esc').click({ timeout: 1500 }).catch(() => {})
      await chrome(path)
      await button('Mostrar números').click({ timeout: 4000 })
      await sleep(3500)
      record.number = await numberOf('Apagar')
      await write(`clique no ${record.number ?? 1}`)
      await sleep(2500)
      record.question = await words()
      await both(`s-lone${path.slice(1)}`)
      await hud.locator('[data-bar-cancel]').click({ timeout: 4000 })
      await sleep(1500)
    } catch (error) {
      record.problem = String(error).slice(0, 300)
    }
    result.safety.push(record)
    say(JSON.stringify(record))
    save()
  }
  // Urdu, right to left: the bar and the numbers.
  try {
    for (const page of [app.page, hud]) await page.evaluate(() => localStorage.setItem('nuphos.locale', 'ur'))
    await app.page.reload()
    await hud.reload()
    await sleep(4000)
    await chrome('/pedidos')
    const ur = { case: 'urdu', dir: await hud.evaluate(() => document.documentElement.dir) }
    await both('s-ur-1-idle')
    await hud.locator('[data-bar-numbers]').click({ timeout: 5000 })
    await sleep(3500)
    await both('s-ur-2-numbers')
    await write('40')
    await sleep(900)
    await both('s-ur-7-missing')
    await chrome('/lone')
    await sleep(2500)
    await write('clique no 1')
    await sleep(2500)
    await both('s-ur-6-delete')
    await hud.locator('[data-bar-cancel]').click({ timeout: 4000 })
    await sleep(1500)
    result.safety.push(ur)
    say(JSON.stringify(ur))
  } catch (error) {
    result.safety.push({ case: 'urdu', problem: String(error).slice(0, 300) })
    await both('s-ur-problem')
  }
  save()
  for (const page of [app.page, hud]) await page.evaluate(() => localStorage.setItem('nuphos.locale', 'pt-BR'))
  await app.page.reload()
  await hud.reload()
  await sleep(4000)
  sh('pkill', ['-f', 'user-data-dir=/tmp/app-chrome'])

  // What the app itself numbers in eight common apps, and how long it takes.
  const folder = join(process.env.HOME, 'Desktop', 'Contratos')
  mkdirSync(folder, { recursive: true })
  for (const name of ['Contrato antigo.pdf', 'Orcamento.txt', 'Foto.png']) writeFileSync(join(folder, name), 'x')
  writeFileSync(join(out, 'carta.txt'), 'Proposta\n')
  const apps = [
    ['Finder', 'Finder', [folder]],
    ['Safari', 'Safari', ['https://pt.wikipedia.org/wiki/Brasil']],
    ['Google Chrome', 'Google Chrome', ['https://pt.wikipedia.org/wiki/Brasil']],
    ['Notes', 'Notes', []],
    ['Mail', 'Mail', []],
    ['System Settings', 'System Settings', []],
    ['TextEdit', 'TextEdit', [join(out, 'carta.txt')]],
    ['Calendar', 'Calendar', []],
  ]
  for (const [app_, process_, files] of apps) {
    sh('open', ['-a', app_, ...files])
    await sleep(7000)
    if (app_ === 'Notes' || app_ === 'Calendar') {
      for (const button of ['Continuar', 'Cancelar', 'Continuar']) {
        sh(process.env.LISTER, [pidOf(process_), '--press', button])
        await sleep(2000)
      }
    }
    await front(app_)
    const shown = await show()
    const seen = controls(process_)
    shot(`app-${app_.replace(' ', '-')}`)
    const record = { app: app_, ms: shown.ms, badges: shown.badges, items: seen.items, window: seen.window, bar: shown.bar }
    result.apps.push(record)
    say(`${app_}: ${shown.badges.length} numbered in ${shown.ms} ms, lister ${seen.items?.length}`)
    await hide()
    // Again, now that the app has answered a reading once.
    const again = await show()
    record.againMs = again.ms
    await hide()
    save()
  }
} catch (error) {
  result.errors.push(String(error?.stack ?? error))
  say(String(error?.stack ?? error))
  shot('error')
} finally {
  save()
  site.close()
  sh('cp', ['/tmp/app.log', '/tmp/app-errors.log', out])
  sh('pkill', ['-f', '/Applications/Mexerica.app/Contents/MacOS'])
  await stopAll()
}
process.exit()
