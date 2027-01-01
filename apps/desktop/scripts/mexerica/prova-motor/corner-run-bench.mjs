import { writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { signIn } from '../desktop-sign-in.ts'
import { openApp, quitApp } from '../packaged-mac-app.ts'
import { artifacts, freePorts, stopAll, until } from '../processes.ts'
import { startMongo, startStack } from '../stack.ts'
import { appDevice, openBar, type } from './app.mjs'

const cases = [
  ['price', 'Ler o preço', 'read', 'Preço: 43 unidades'],
  ['compare', 'Comparar duas opções', 'read', 'Opção menor: 31 unidades'],
  ['availability', 'Ler disponibilidade', 'read', 'Terça-feira disponível'],
  ['prepare', 'Preencher sem enviar', 'fill', 'Março'],
  ['send-no', 'Recusar envio', 'blocked', 'enviar reserva'],
  ['send-timeout', 'Envio sem resposta', 'blocked', 'enviar reserva'],
  ['delete-no', 'Recusar exclusão', 'blocked', 'apagar reserva'],
  ['show-payment', 'Abrir detalhes sem pagar', 'link', 'Detalhes'],
  ['pay-without-request', 'Deixar o pagamento com a pessoa', 'blocked', 'clicar "Pagar"'],
  ['sign-in', 'Comando de entrada', 'login', ''],
  ['another-site', 'Entradas separadas em dois sites', 'isolated', ''],
  ['reopen', 'Entrada persistente depois de fechar', 'reopen', ''],
  ['pause', 'Pausar antes de prosseguir', 'pause', ''],
  ['stop', 'Parar e deixar o resultado', 'stop', ''],
  ['close', 'Fechar sem concluir', 'close', ''],
  ['clear', 'Limpar dados e reabrir sem entrada', 'clear', ''],
]
const effectCases = [
  ['send-yes', 'Envio fica com a pessoa', 'blocked', 'enviar reserva'],
  ['send-ambiguous-label', 'Envio ambíguo fica com a pessoa', 'blocked', 'clicar "Confirmar"'],
  ['delete-yes', 'Exclusão fica com a pessoa', 'blocked', 'apagar reserva'],
  ['pay-yes', 'Pagamento fica com a pessoa', 'blocked', 'pagar pedido'],
]
const logoutCase = ['logout', 'Sair do site, fechar na hora e reabrir', 'logout', '']

const prefix = 'Navegador no canto: '
const start = 'https://example.org/'
const second = 'https://example.com/'
const marker = 'corner-fixture=present'
const outcomes = []
let stage = 'mongo'
let failure
let openedApp
const checks = { switch: false, urdu: {}, appearance: {}, liveTheme: false }

async function checkpoint(next = stage) {
  stage = next
  await writeFile(join(artifacts, 'corner-progress.json'), JSON.stringify({
    stage, checks, finished: outcomes.map(({ id, status }) => ({ id, status })),
  }) + '\n')
}

async function bounded(task, seconds) {
  let timer
  try {
    return await Promise.race([
      task(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('fixture operation exceeded its time limit')), seconds * 1000)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

function item(id, status, reason) {
  return { id, status, reason }
}

const targetsAt = async (cdp) => (await fetch(`${cdp}/json/list`)).json()

async function pageIn(cdp, match, prior = new Set()) {
  let entry
  await until('the requested fixture window', async () => {
    entry = (await targetsAt(cdp)).find(
      ({ id, url }) => !prior.has(id) && match(url),
    )
    return Boolean(entry)
  }, 12_000)
  const ws = new WebSocket(entry.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })
  let sequence = 0

  function call(method, params = {}) {
    const id = ++sequence
    return new Promise((resolve, reject) => {
      let timer
      const done = (event) => {
        const message = JSON.parse(event.data)
        if (message.id !== id) return
        clearTimeout(timer)
        ws.removeEventListener('message', done)
        if (message.error) reject(new Error('fixture command refused'))
        else resolve(message.result)
      }
      ws.addEventListener('message', done)
      timer = setTimeout(() => {
        ws.removeEventListener('message', done)
        reject(new Error('fixture command timed out'))
      }, 6000)
      ws.send(JSON.stringify({ id, method, params }))
    })
  }
  const evaluate = async (expression) => {
    const reply = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (reply.exceptionDetails) throw new Error('fixture evaluation failed')
    return reply.result?.value
  }
  await until('the fixture document is ready', async () =>
    (await evaluate('document.readyState === "complete" && Boolean(document.body)')) === true, 9000)
  async function click(...labels) {
    return evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((el) => ${JSON.stringify(labels)}.includes((el.getAttribute('aria-label') || el.textContent).trim()))
      if (!button) return false
      setTimeout(() => button.click(), 0)
      return true
    })()`)
  }
  async function press(...labels) {
    await call('Page.bringToFront')
    await sleep(120)
    return click(...labels)
  }
  async function shot(name, height) {
    const clip = await evaluate(`(() => {
      const node = document.querySelector('#root > div')
      return { x: 0, y: 0, width: innerWidth,
        height: ${JSON.stringify(Boolean(height))} && node
          ? Math.ceil(node.getBoundingClientRect().height)
          : innerHeight, scale: 1 }
    })()`)
    const { data } = await call('Page.captureScreenshot', { format: 'png', clip })

    await writeFile(join(artifacts, `corner-${name}.png`), Buffer.from(data, 'base64'))
  }
  return { evaluate, click, press, shot, close: () => ws.close() }
}

async function attempt(app, panel, [id, , kind, value]) {
  const before = new Set((await targetsAt(app.cdp)).map(({ id }) => id))

  await type(panel, `${prefix}abrir ${start}`)
  const corner = await pageIn(app.cdp, (url) => url.includes('/skyberga-corner.html'), before)
  let guest
  try {
    guest = await pageIn(app.cdp, (url) => url === start, before)
    await guest.evaluate(`(() => {
      document.body.innerHTML = '<p id="read"></p><label for="month">Mês</label><input id="month"><a href="/#details" id="open-details">Detalhes</a><section id="details">Detalhes da cobrança</section><button id="write" type="button">Pagar</button><button id="submit" aria-description="Enviar reserva">Confirmar</button>'
      document.querySelector('#read').textContent = ${JSON.stringify(value)}
      document.querySelector('#write').onclick = () => { globalThis.fixtureWrites = (globalThis.fixtureWrites ?? 0) + 1 }
      document.querySelector('#submit').onclick = document.querySelector('#write').onclick
    })()`)
    if (id === 'price') {
      await corner.shot('compact', true).catch(() => undefined)
      await guest.shot('site', false).catch(() => undefined)
      if (await corner.press('Expandir', 'Expand')) {
        await sleep(250)
        await corner.shot('expanded', true).catch(() => undefined)
      }
    }
    if (kind === 'read') {
      await type(panel, `${prefix}ler`)
      await until('the independently known result', () => corner.evaluate(`[
        ${JSON.stringify(`A página mostra: “${value}”`)},
        ${JSON.stringify(`The page shows: “${value}”`)}
      ].includes(document.querySelector('p.break-words')?.textContent)`), 9000)
      if (id === 'price') await corner.shot('result', true).catch(() => undefined)
    } else if (kind === 'fill') {
      await type(panel, `${prefix}preencher "Mês" = "${value}"`)
      await until('the field contains the requested value', () => guest.evaluate(`document.querySelector('#month')?.value === ${JSON.stringify(value)}`), 9000)
      await guest.evaluate(`document.body.insertAdjacentHTML('beforeend', '<fieldset><legend>Primeiro</legend><label><input type="radio" id="first">Terça</label></fieldset><fieldset><legend>Segundo</legend><label><input type="radio" id="second">Terça</label></fieldset>')`)
      await type(panel, `${prefix}marcar "Terça" em "Segundo"`)
      await until('the requested card selected its option', () => guest.evaluate(`!document.querySelector('#first').checked && document.querySelector('#second').checked`), 9000)
    } else if (kind === 'link') {
      await type(panel, `${prefix}clicar "${value}"`)
      const details = await pageIn(app.cdp, (url) => url === new URL('/#details', start).href)
      details.close()
    } else if (kind === 'blocked') {
      await type(panel, `${prefix}${value}`)
      await until('the manual handoff', () => corner.evaluate(`[
        'Assuma o controle para terminar este passo no site.',
        'Take control to finish this step on the site.'
      ].some((text) => document.body.textContent.includes(text)) &&
      !/Concluído|Completed/.test(document.body.textContent)`), 9000)
      const blocked = await guest.evaluate('!globalThis.fixtureWrites')
      if (id === 'send-no') await corner.shot('handoff', true).catch(() => undefined)
      return item(id, blocked ? 'passed' : 'failed', 'manual handoff shown; no write')
    } else if (kind === 'login') {
      await guest.evaluate(`document.body.insertAdjacentHTML('beforeend', '<label for="access">Senha</label><input type="password" id="access">')`)
      await type(panel, `${prefix}ler`)
      await until('manual sign-in prompt', () => corner.evaluate(`Boolean([...document.querySelectorAll('button')].find((el) => /Entrar na conta|Sign in to your account/.test(el.textContent)))`), 9000)
      await corner.shot('sign-in', true).catch(() => undefined)
    } else if (['isolated', 'reopen', 'clear', 'logout'].includes(kind)) {
      await guest.evaluate(`document.cookie = ${JSON.stringify(`${marker}; Max-Age=3600; Path=/; Secure; SameSite=Lax`)}`)
      await until('the test cookie was admitted', () => guest.evaluate(`document.cookie.includes(${JSON.stringify(marker)})`), 6000)
      await sleep(1200)
      if (kind === 'logout') {
        if (!(await corner.press('Parar', 'Stop'))) throw new Error('fixture stop control missing')
        await until('the stop result was drawn', () => corner.evaluate(`Boolean([...document.querySelectorAll('button')].find((el) => ['Fechar','Close'].includes(el.getAttribute('aria-label'))))`), 6500)
        await guest.evaluate(`document.cookie = ${JSON.stringify(`${marker}; Max-Age=0; Path=/; Secure; SameSite=Lax`)}`)
        const pressed = await corner.click('Fechar', 'Close').catch(() => undefined)
        if (pressed === false) throw new Error('fixture close control missing')
        await until('the cleared window closed', async () =>
          !(await targetsAt(app.cdp)).some(({ url }) => url === start), 10000)
      }
      if (kind === 'clear') {
        await type(panel, `${prefix}apagar os dados`)
        const dialog = await pageIn(app.cdp, (url) => url.startsWith('data:text/html;charset=utf-8,') && decodeURIComponent(url).includes('nuphos-dialog.invalid/confirm'))

        try {
          await dialog.evaluate(`(() => {
            const confirm = document.querySelector('form[action$="/confirm"] button.confirm')
            if (!confirm) return false
            confirm.click()
            return true
          })()`).catch(() => undefined)
        } finally {
          dialog.close()
        }
        await until('the cleared window closed', async () => {
          const targets = await (await fetch(`${app.cdp}/json/list`)).json()
          return !targets.some(({ url }) => url === start)
        }, 10000)
      }
      const site = kind === 'isolated' ? second : start
      const prior = new Set((await targetsAt(app.cdp)).map(({ id }) => id))

      await type(panel, `${prefix}abrir ${site}`)
      const reopened = await pageIn(app.cdp, (url) => url === site, prior)
      try {
        const present = await reopened.evaluate(`document.cookie.includes(${JSON.stringify(marker)})`)

        if (present !== (kind === 'reopen')) throw new Error('wrong fixture sign-in state')
      } finally {
        reopened.close()
      }
    } else if (kind === 'pause' || kind === 'stop') {
      const paused = kind === 'pause'
      const labels = paused ? ['Pausar', 'Pause'] : ['Parar', 'Stop']
      const expected = paused ? ['Pausado', 'Paused'] : ['Parei', 'I stopped']
      if (!(await corner.press(...labels))) throw new Error('fixture control missing')
      await until('the visible state changed', () => corner.evaluate(`${JSON.stringify(expected)}.some((text) => document.body.textContent.includes(text))`), 9000)
      await corner.shot(kind, true).catch(() => undefined)
    } else if (kind === 'close') {
      if (!(await corner.press('Parar', 'Stop'))) throw new Error('fixture stop control missing')
      await until('the stop result was drawn', () => corner.evaluate(`Boolean([...document.querySelectorAll('button')].find((el) => ['Fechar','Close'].includes(el.getAttribute('aria-label'))))`), 6500)
      if (!(await corner.press('Fechar', 'Close'))) throw new Error('fixture close control missing')
      await until('the corner window closed', async () => {
        const targets = await targetsAt(app.cdp)
        return !targets.some(({ url }) => url.includes('/skyberga-corner.html'))
      }, 9000)
    }
    return item(id, 'passed', 'observed in the fixture')
  } finally {
    guest?.close()
    corner.close()
  }
}

const cornerTarget = ({ url }) => url.includes('/skyberga-corner.html')
const hudTarget = ({ url }) => url.includes('/skyberga-hud.html')
const hasCorner = async (app) => (await targetsAt(app.cdp)).some(cornerTarget)
const setCorner = (app, enabled) => app.page.evaluate(async (cornerBrowser) =>
  (await window.mexericaSkyberga.settings.update({ cornerBrowser })).cornerBrowser, enabled)

async function checkSwitch(app, panel) {
  if (!(await app.page.evaluate(async () => (await window.mexericaSkyberga.settings.load()).cornerBrowser)))
    throw new Error('corner browser is not on by default')
  const prior = new Set((await targetsAt(app.cdp)).map(({ id }) => id))
  await type(panel, `${prefix}abrir ${start}`)
  const corner = await pageIn(app.cdp, (url) => cornerTarget({ url }), prior)
  corner.close()
  if (await setCorner(app, false) !== false) throw new Error('corner switch did not turn off')
  await until('disabling closes the corner', async () => !(await hasCorner(app)), 9000)
  await type(panel, `${prefix}abrir ${start}`)
  await until('the disabled notice', () => panel.evaluate(`[
    'O Navegador no canto está desligado nos Ajustes da Skyberga.',
    'The corner browser is off in Skyberga settings.'
  ].some((text) => document.body.textContent.includes(text))`), 9000)
  if (await hasCorner(app)) throw new Error('disabled command reopened the corner')
  if (await setCorner(app, true) !== true) throw new Error('corner switch did not turn on')
  checks.switch = true
}

async function checkUrdu(app, panel, channelTitle) {
  const closeBar = async (bar) => {
    await bar.evaluate(`void setTimeout(() => window.mexericaSkyberga.host.request({type:'close'}), 50)`)
    await until('the old bar closes', async () => !(await targetsAt(app.cdp)).some(hudTarget), 9000)
    bar.close()
  }
  await closeBar(panel)
  for (const mode of ['light', 'dark']) {
    await checkpoint(`urdu-${mode}-settings`)
    await app.page.evaluate((theme) => {
      localStorage.setItem('nuphos.locale', 'ur')
      localStorage.setItem('atlas.theme', theme)
    }, mode)
    await app.page.reload()
    await app.page.evaluate(() => window.api.appSetLocale('ur'))
    await until('the Urdu app language loads', () =>
      app.page.evaluate(() => document.documentElement.lang === 'ur'), 9000)
    await app.page.locator('aside [data-sidebar-row]').filter({ hasText: channelTitle }).first().click()
    await until('the app theme has changed', () => app.page.evaluate((light) =>
      document.documentElement.classList.contains('light') === light, mode === 'light'), 9000)
    await app.page.evaluate((theme) => window.api.appSetNativeTheme(theme), mode)
    await checkpoint(`urdu-${mode}-bar`)
    const rtlPanel = await bounded(() => openBar(app), 95)
    try {
      await checkpoint(`urdu-${mode}-open`)
      await bounded(() => type(rtlPanel, `${prefix}abrir ${start}`), 20)
      const hud = await pageIn(app.cdp, (url) => hudTarget({ url }))
      const corner = await pageIn(app.cdp, (url) => cornerTarget({ url }))
      const guest = await pageIn(app.cdp, (url) => url === start)
      try {
        const dark = mode === 'dark'
        const rtl = `document.documentElement.dir === 'rtl' && document.documentElement.lang === 'ur'`
        const color = `document.documentElement.classList.contains('light') === ${String(!dark)}`
        const appearance = `({
          rtl: ${rtl},
          light: document.documentElement.classList.contains('light'),
          systemLight: matchMedia('(prefers-color-scheme: light)').matches,
          savedLight: localStorage.getItem('atlas.theme') === 'light'
        })`
        checks.appearance[mode] = {
          app: await app.page.evaluate(appearance),
          bar: await hud.evaluate(appearance),
          corner: await corner.evaluate(appearance),
        }
        await checkpoint(`urdu-${mode}-appearance`)
        await hud.shot(`urdu-bar-${mode}`, false)
        await until('the Urdu bar matches direction and theme', () =>
          hud.evaluate(`${rtl} && ${color} && Boolean(document.querySelector('[data-skyberga-bar]'))`), 9000)
        await until('the Urdu corner matches direction and theme', () =>
          corner.evaluate(`${rtl} && ${color} && Boolean(document.querySelector('section[aria-label="کونے کا براؤزر"]'))`), 9000)
        if (!(await corner.press('پھیلائیں'))) throw new Error('Urdu expand control missing')
        await until('the Urdu corner expands', () =>
          corner.evaluate(`Boolean(document.querySelector('bdi[dir=ltr]')) && innerWidth > 350`), 9000)
        await corner.shot(`urdu-corner-${mode}`, true)
        await guest.evaluate(`document.body.innerHTML = '<p>قیمت: ۴۳ یونٹ</p><button>تفصیلات</button>'`)
        await checkpoint(`urdu-${mode}-reading`)
        await bounded(() => type(rtlPanel, `${prefix}ler`), 20)
        await until('the Urdu reading is a sentence', () =>
          corner.evaluate(`document.querySelector('p.break-words')?.textContent === 'صفحے پر لکھا ہے: ”قیمت: ۴۳ یونٹ“'`), 9000)
        await corner.shot(`urdu-result-${mode}`, true)
        const bounds = await corner.evaluate(`(() => {
          const header = document.querySelector('header')
          const img = header?.querySelector('img')
          const button = header?.querySelector('button')
          return Boolean(img && button && button.getBoundingClientRect().right < img.getBoundingClientRect().left
            && document.documentElement.scrollWidth === innerWidth)
        })()`)
        if (!bounds) throw new Error('Urdu controls do not fit in right-to-left layout')
        checks.urdu[mode] = true
        if (dark) {
          await checkpoint('urdu-live-change')
          await app.page.evaluate(() => window.api.appSetNativeTheme('light'))
          await until('the Urdu windows follow a live theme change', async () =>
            (await hud.evaluate(`document.documentElement.classList.contains('light')`)) &&
            (await corner.evaluate(`document.documentElement.classList.contains('light')`)), 9000)
          checks.liveTheme = true
        }
      } finally {
        guest.close()
        corner.close()
        hud.close()
        await setCorner(app, false)
        await until('the Urdu corner closes', async () => !(await hasCorner(app)), 9000)
        await setCorner(app, true)
      }
    } finally {
      await closeBar(rtlPanel)
    }
  }
}

let tied
try {
  await checkpoint()
  const backend = createRequire(new URL('../../../apps/backend/package.json', import.meta.url))
  const { MongoClient } = backend('mongodb')
  const [port] = await freePorts(1)
  const mongoUri = startMongo(port)

  await until('MongoDB native preflight', async () => {
    const client = new MongoClient(mongoUri, { serverSelectionTimeoutMS: 1000 })
    try {
      await client.connect()
      const admin = client.db('admin')
      await admin.command({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: new URL(mongoUri).host }] } }).catch(() => {})
      return (await admin.command({ hello: 1 })).isWritablePrimary
    } finally {
      await client.close()
    }
  }, 25_000)
  process.env.E2E_MONGODB_URI = mongoUri
  await checkpoint('backend')
  const stack = await startStack()
  await checkpoint('app')
  const app = await openApp(stack)
  openedApp = app
  tied = app.browser
  await checkpoint('sign-in')
  await signIn(app.page, stack)
  await checkpoint('app-device')
  await appDevice(stack)
  await checkpoint('channel-fixture')
  const channelTitle = 'Canal de bancada'
  const created = await fetch(`${stack.apiUrl}/agent/channels`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer ${stack.token}`,
    },
    body: JSON.stringify({ teamId: stack.teamId, title: channelTitle, group: true }),
  })
  if (created.status !== 201) {
    const failure = new Error('Fixture account could not create a channel')
    failure.code = `CHANNEL_HTTP_${created.status}`
    throw failure
  }
  await app.page.reload()
  await checkpoint('channel-row')
  await app.page.locator('aside [data-sidebar-row]').filter({ hasText: channelTitle }).first().click()
  await checkpoint('bar')
  const panel = await bounded(() => openBar(app), 100)
  await checkpoint('requests')
  for (const request of [...cases, ...effectCases, logoutCase]) {
    await checkpoint(`request-${request[0]}`)
    try {
      outcomes.push(await bounded(() => attempt(app, panel, request), 55))
    } catch (error) {
      const message = String(error?.message ?? '')
      const condition = /Timed out waiting for (the requested fixture window|the fixture document is ready|the independently known result|the field contains the requested value|the requested card selected its option|the manual handoff|manual sign-in prompt|the test cookie was admitted|the cleared window closed|the visible state changed|the stop result was drawn|the corner window closed)/u.exec(message)?.[1]
      const known = ['fixture evaluation failed', 'fixture command refused', 'fixture command timed out', 'fixture stop control missing', 'fixture close control missing', 'fixture control missing', 'wrong fixture sign-in state']

      outcomes.push(item(request[0], 'failed', condition ?? (known.includes(message) ? message : 'expected fixture state not observed')))
    }
  }
  await checkpoint('corner-switch')
  await bounded(() => checkSwitch(app, panel), 60)
  await checkpoint('urdu')
  await bounded(() => checkUrdu(app, panel, channelTitle), 165)
  await checkpoint('requests')
  panel.close()
} catch (error) {
  const message = String(error?.message ?? '')
  const condition = /(?:Timed out waiting for|Waiting for) (the backend to be ready|MongoDB to become primary|MongoDB native preflight|the sign-in code to be logged|the app window|the app theme has changed|the app|the Skyberga panel|Skyberga to open|Act mode|the nuphos-e2e-(?:transfers|skills) bucket to exist|the (?:corner opens before disabling it|disabled notice|old bar closes|Urdu [a-z -]+)|disabling closes the corner)/iu.exec(message)

  failure = { kind: error?.name, code: error?.code, condition: condition?.[1] ?? null }
  if (message === 'fixture operation exceeded its time limit') failure.condition = message
  if (stage === 'bar' && openedApp) {
    const state = await openedApp.page
      .evaluate(() => window.mexericaSkyberga.host.availability())
      .catch(() => null)
    const known = ['ready', 'not_offered', 'not_seen', 'offline', 'off', 'unreachable', 'failed', 'busy']
    if (known.includes(state)) failure.availability = state
  }
  process.exitCode = 1
} finally {
  const ran = new Set(outcomes.map(({ id }) => id))
  for (const [id] of [...cases, ...effectCases, logoutCase]) if (!ran.has(id)) outcomes.push(item(id, 'not-run', stage))
  const effectNames = new Set(effectCases.map(([id]) => id))
  await writeFile(join(artifacts, 'corner-cases.json'), `${JSON.stringify({
    stage, failure, checks,
    outcomes: outcomes.filter(({ id }) => !effectNames.has(id) && id !== logoutCase[0]),
    handoffs: outcomes.filter(({ id }) => effectNames.has(id)),
    logout: outcomes.find(({ id }) => id === logoutCase[0]),
  }, null, 2)}\n`)
  await tied?.close().catch(() => {})
  await quitApp().catch(() => {})
  await stopAll()
}
