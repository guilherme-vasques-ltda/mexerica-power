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

  // Urdu, right to left: the bar and the numbers.
  const both = async (name) => {
    await barShot(name)
    shot(name)
  }
  const look = async (name) => {
    const seen = await hud.evaluate(() => ({
      lang: document.documentElement.lang,
      dir: document.documentElement.dir,
      saved: localStorage.getItem('nuphos.locale'),
      bar: document.querySelector('[data-skyberga-bar]')?.getAttribute('data-skyberga-bar'),
      text: document.querySelector('[data-skyberga-bar]')?.innerText,
    }))
    result.safety.push({ case: name, ...seen })
    say(JSON.stringify({ case: name, ...seen }))
    await both(name)
    save()
  }
  const wake = () =>
    hud.evaluate(() => {
      const bar = document.querySelector('[data-skyberga-bar]')
      bar?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
      bar?.querySelector('button[aria-expanded=false]')?.click()
    })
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
  for (const page of [app.page, hud]) {
    await page.addInitScript(() => {
      localStorage.setItem('nuphos.locale', 'ur')
      Object.defineProperty(navigator, 'languages', { get: () => ['ur'] })
    })
    await page.reload()
  }
  await sleep(8000)
  for (const theme of ['light', 'dark']) {
    await hud.emulateMedia({ colorScheme: theme })
    await chrome('/pedidos')
    await wake()
    await sleep(800)
    await look(`s-ur-${theme}-1-idle`)
    await hud.locator('[data-bar-numbers]').click({ timeout: 5000 })
    await sleep(3500)
    await look(`s-ur-${theme}-2-numbers`)
    await write('40')
    await sleep(900)
    await look(`s-ur-${theme}-7-missing`)
    await chrome('/lone')
    await wake()
    await hud.locator('[data-bar-numbers]').click({ timeout: 1500 }).catch(() => {})
    await sleep(3000)
    await write('1')
    await sleep(2500)
    await look(`s-ur-${theme}-6-delete`)
    await hud.locator('[data-bar-cancel]').click({ timeout: 4000 })
    await sleep(2000)
    await wake()
    await look(`s-ur-${theme}-after`)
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
