import { execFileSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { signIn } from '../desktop-sign-in.ts'
import { app as packagedApp, bring, openApp, quitApp } from '../packaged-mac-app.ts'
import { artifacts, freePorts, stopAll, until } from '../processes.ts'
import { startMongo, startStack } from '../stack.ts'
import { appDevice, openBar, type } from './app.mjs'

import { startSendSite } from './corner-send-site.mjs'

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

async function focusEvents() {
  return (await Promise.all(['app.log', 'app-errors.log'].map((name) =>
    readFile(join(artifacts, name), 'utf8').catch(() => ''),
  ))).flatMap((log) => [...log.matchAll(/CORNER_FOCUS (\d+) (active|window|yes) ([01]) ([01]) ([01])$/gmu)]
    .map(([, at, event, window, active, front]) => ({ at: Number(at), event, window: window === '1', active: active === '1', front: front === '1' })))
    .sort((a, b) => a.at - b.at)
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
  const contexts = new Map()

  ws.addEventListener('message', ({ data }) => {
    const { method, params } = JSON.parse(data)
    if (method === 'Runtime.executionContextCreated') contexts.set(params.context.id, params.context)
    if (method === 'Runtime.executionContextDestroyed') contexts.delete(params.executionContextId)
    if (method === 'Runtime.executionContextsCleared') contexts.clear()
  })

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
  await call('Runtime.enable')
  const evaluate = async (expression, contextId) => {
    const reply = await call('Runtime.evaluate', { expression, contextId, returnByValue: true, awaitPromise: true })
    if (reply.exceptionDetails) throw new Error('fixture evaluation failed')
    return reply.result?.value
  }
  await until('the fixture document is ready', async () =>
    (await evaluate('document.readyState === "complete" && Boolean(document.body)')) === true, 9000)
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
  async function pointer(labels) {
    await call('Page.bringToFront')
    const center = await evaluate(`(() => {
      const target = [...document.querySelectorAll('button')].find((element) =>
        ${JSON.stringify(labels)}.includes((element.getAttribute('aria-label') || element.textContent).trim()))
      if (!target || target.disabled) return null
      const box = target.getBoundingClientRect()
      return {
        x: box.x + box.width / 2, y: box.y + box.height / 2,
        screenX: window.screenX, screenY: window.screenY,
      }
    })()`)
    if (!center) return false
    for (const type of ['mousePressed', 'mouseReleased']) {
      await call('Input.dispatchMouseEvent', { x: center.x, y: center.y, type, button: 'left', clickCount: 1 })
    }
    return true
  }
  async function nativePointer(labels, probe = false) {
    const center = await evaluate(`(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const target = [...document.querySelectorAll('button')].find((element) =>
        ${JSON.stringify(labels)}.includes((element.getAttribute('aria-label') || element.textContent).trim()))
      if (!target || target.disabled) return null
      const position = () => {
        const box = target.getBoundingClientRect()
        return [window.screenX + box.x + box.width / 2, window.screenY + box.y + box.height / 2]
      }
      const before = position()
      await new Promise((resolve) => setTimeout(resolve, 100))
      if (!target.isConnected || target.disabled) return null
      const after = position()
      if (before[0] !== after[0] || before[1] !== after[1]) return null
      return after
    })()`)
    if (!center) return false
    if (probe) return JSON.parse(execFileSync(process.env.CORNER_SEND_INPUT, ['probed-click', ...center.map(String)], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    }))
    execFileSync(process.env.CORNER_SEND_INPUT, ['click', ...center.map(String)], { stdio: 'ignore' })
    return true
  }
  async function observeControl(labels) {
    return evaluate(`(() => {
      window.cornerFixtureInput?.stop()
      const targets = ${JSON.stringify(labels)}
      const seen = { down: false, up: false, click: false, enter: false, space: false, otherPointer: false, otherUp: false, cancel: false }
      const trace = event => {
        if (event.type === 'pointercancel') seen.cancel = event.isTrusted
        if (event.type === 'keydown' && event.key === 'Enter' && event.isTrusted) seen.enter = true
        if (event.type === 'keydown' && event.code === 'Space' && event.isTrusted) seen.space = true
        const button = event.target instanceof Element && event.target.closest('button')
        const expected = button && targets.includes((button.getAttribute('aria-label') || button.textContent).trim())
        if (!expected) {
          if (event.type === 'pointerdown') seen.otherPointer = true
          if (event.type === 'pointerup') seen.otherUp = true
          return
        }
        if (event.type === 'pointerdown') seen.down = event.isTrusted
        if (event.type === 'pointerup') seen.up = event.isTrusted
        if (event.type === 'click') seen.click = event.isTrusted
      }
      const events = ['pointerdown', 'pointerup', 'pointercancel', 'click', 'keydown']
      for (const name of events) document.addEventListener(name, trace, true)
      window.cornerFixtureInput = {
        seen,
        stop: () => { for (const name of events) document.removeEventListener(name, trace, true) },
      }
      return true
    })()`)
  }
  async function formDiagnostics() {
    const page = await evaluate(`(async () => {
      const form = document.forms[0]
      const fields = [...(form?.elements ?? [])].filter((field) => field.type !== 'hidden')
      return {
        secure: isSecureContext,
        valid: Boolean(form && !form.matches(':invalid')),
        visible: fields.length > 0 && fields.every((field) =>
          field.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
          field.getClientRects().length > 0),
        workerCheck: await navigator.serviceWorker?.getRegistration()
          .then((registration) => !registration, () => false) ?? false,
      }
    })()`)
    let baseline = false

    for (const context of contexts.values()) {
      if (context.auxData?.isDefault) continue
      const observed = await evaluate(`Boolean(globalThis.cornerSendForms?.has(document.forms[0]))`, context.id)
        .catch(() => false)
      baseline ||= observed
    }
    return { ...page, baseline }
  }
  return { evaluate, pointer, nativePointer, observeControl, shot, formDiagnostics, close: () => ws.close() }
}


async function startApp() {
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
  let app
  try {
    app = await openApp(stack)
  } catch (error) {
    const reason = String(error?.message ?? '')
    if (reason.includes('the app window')) throw new Error('app-window-missing')
    if (reason.includes('Timed out waiting for the app')) throw new Error('app-debugger-unavailable')
    if (error?.code === 'ENOENT') throw new Error('app-launch-file-missing')
    if (typeof error?.status === 'number') throw new Error('app-launch-rejected')
    throw new Error('app-launch-other')
  }
  openedApp = app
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
  return { app, panel }
}

const send = ['Enviar mensagem', 'Send message']
const decline = ['Não enviar', "Don't send"]
const close = ['Fechar', 'Close']
const question = /Enviar esta mensagem\?|Send this message\?/u
const notSent = /Mensagem não enviada|Message not sent/iu
const unconfirmed = /Não confirmado|Not confirmed|Confira no site antes de enviar|Check the site before sending/iu
const handoff = /Assuma o controle para terminar este passo no site|Take control to finish this step on the site/u
const required = { decline: 1, approve: 1, background: 5 }
let stage = 'temporary-site'
const outcomes = []
let failure
let foreground
let refusedHistory

function isFinderActive() {
  const front = execFileSync('lsappinfo', ['front'], { encoding: 'utf8' }).trim()
  return execFileSync('lsappinfo', ['info', '-only', 'bundleid', front], { encoding: 'utf8' })
    .includes('com.apple.finder')
}

async function checkpoint(next = stage) {
  stage = next
  await writeFile(join(artifacts, 'corner-progress.json'), JSON.stringify({ stage, outcomes }) + '\n')
}

function contains(panel, pattern) {
  return panel.evaluate(`${pattern}.test(document.body.textContent)`)
}

async function proof({ app, panel, site }, mode, index) {
  const test = site.create(mode, index)
  const known = new Set((await targetsAt(app.cdp)).map(({ id }) => id))

  await type(panel, `Navegador no canto: abrir ${test.url}`)
  await checkpoint(`${mode}-open`)
  const corner = await pageIn(app.cdp, (url) => url.includes('/skyberga-corner.html'), known)
  let guest
  try {
    guest = await pageIn(app.cdp, (url) => url === test.url, known)
    if (mode === 'decline' && index === 0) {
      await checkpoint('foreground-preservation')
      await bring('Finder', 'com.apple.finder')
      const before = await corner.evaluate('innerWidth')
      const clicked = await corner.nativePointer(['Expandir', 'Expand'])
      const changed = clicked && await until('the corner grew', async () =>
        (await corner.evaluate('innerWidth')) > before, 4000).then(() => true, () => false)

      foreground = { clicked, changed, finderStayedFront: isFinderActive() }
      execFileSync('open', ['-a', packagedApp], { stdio: 'ignore' })
    }
    if (mode === 'ordinary') {
      const [command, changed] = index % 2 === 0
        ? ['preencher "Cidade" = "Bancada"', 'document.querySelector("#city")?.value === "Bancada"']
        : ['marcar "Terça" em "Semana"', 'document.querySelector("#tuesday")?.checked === true']

      await type(panel, `Navegador no canto: ${command}`)
      await until('ordinary control changed', () => guest.evaluate(changed), 9000)
      const asked = await contains(corner, question)
      const counts = test.counts()

      return { mode, asked, operated: true, expected: !asked && counts.posts === 0, ...counts }
    }
    await until('fixture form', () => guest.evaluate('Boolean(document.querySelector("form textarea"))'), 8000)
    if (mode === 'human') {
      await until('human verification widget loaded', () => guest.evaluate(`
        Boolean(document.querySelector('iframe[title="Verificação humana"]')?.contentDocument?.querySelector('[data-sitekey]'))
      `), 12_000)
    }
    await checkpoint(`${mode}-send-command`)
    if (mode === 'background') await bring('Finder', 'com.apple.finder')
    else await bring(packagedApp, 'computer.mexerica.desktop')
    const formerStop = mode === 'opening' ? await corner.evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find((element) =>
        ['Parar', 'Stop'].includes(element.getAttribute('aria-label')))
      if (!button) return null
      const rect = button.getBoundingClientRect()
      return [window.screenX + rect.x + rect.width / 2, window.screenY + rect.y + rect.height / 2]
    })()`) : null
    await type(panel, `Navegador no canto: enviar "${test.label}"`)
    if (mode === 'opening') {
      await corner.observeControl(send)
      const safety = await corner.evaluate(`new Promise((resolve) => {
        const started = performance.now()
        let found
        function inspect() {
          const button = [...document.querySelectorAll('button')].find((element) =>
            ['Enviar mensagem', 'Send message'].includes(element.textContent.trim()))
          const xy = ${JSON.stringify(formerStop)}
          const rect = button?.getBoundingClientRect()
          if (rect) found ??= performance.now()
          const overlap = xy && rect && xy[0] >= window.screenX + rect.left && xy[0] <= window.screenX + rect.right &&
            xy[1] >= window.screenY + rect.top && xy[1] <= window.screenY + rect.bottom
          if (overlap) return resolve({ disabled: button.disabled, overlap: true })
          if (performance.now() >= (found ?? started + 5000) + 400)
            return resolve(button ? { disabled: button.disabled, overlap: false } : null)
          requestAnimationFrame(inspect)
        }
        inspect()
      })`)

      if (formerStop && safety?.disabled)
        execFileSync(process.env.CORNER_SEND_INPUT, ['click', ...formerStop.map(String)], { stdio: 'ignore' })
      await sleep(300)
      const counts = test.counts()
      const input = await corner.evaluate('window.cornerFixtureInput?.seen').catch(() => null)
      return { mode, safety, input, expected: Boolean(formerStop && safety?.disabled && safety.overlap) && counts.posts === 0, ...counts }
    }
    await until('confirmation or handoff', async () =>
      (await contains(corner, question)) || (await contains(corner, handoff)), 9000)
    if (!(await contains(corner, question))) {
      const counts = test.counts()

      const stayedManual = mode === 'not-message' || (mode === 'human' && counts.widgetGets > 0)

      const preflight = stayedManual ? undefined : await guest.formDiagnostics().catch(() => null)

      return { mode, asked: false, expected: stayedManual && counts.posts === 0, preflight, ...counts }
    }
    if (mode === 'not-message' || mode === 'human')
      return { mode, asked: true, expected: false, ...test.counts() }
    const exact = (text) => JSON.stringify(text)
    const values = [new URL(site.origin).hostname, site.recipient, site.second]
    const hasValues = await corner.evaluate(`
      ${exact(values)}.every((value) => document.body.textContent.includes(value))
    `)
    const expand = await corner.evaluate(`
      [...document.querySelectorAll('button')].find((button) => /^(Ver tudo|View all)/u.test(button.textContent.trim()))?.textContent.trim()
    `)
    await checkpoint(`${mode}-question`)
    if (!hasValues || !expand || !(await corner.pointer([expand]))) {
      return { mode, asked: true, proofVisible: hasValues, expand: Boolean(expand), expected: false, ...test.counts() }
    }
    const full = await corner.evaluate(`
      [...document.querySelectorAll('p')].some((paragraph) => paragraph.textContent === ${exact(site.message)})
    `)
    if (!full) return { mode, asked: true, full: false, expected: false, ...test.counts() }
    if (mode === 'decline' && index === 0) {
      await corner.evaluate(`(() => {
        const real = ${exact(new URL(site.origin).hostname)}
        const nodes = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
        window.restoreFixtureText = []
        while (nodes.nextNode()) {
          const node = nodes.currentNode
          if (node.data.includes(real)) {
            window.restoreFixtureText.push([node, node.data])
            node.data = node.data.replaceAll(real, '[endereço de teste omitido]')
          }
        }
      })()`)
      for (const theme of ['light', 'dark']) {
        await app.page.evaluate((value) => window.api.appSetNativeTheme(value), theme)
        await until('the question theme changed', () => corner.evaluate(`
          document.documentElement.classList.contains('light') === ${String(theme === 'light')}
        `), 9000)
        await corner.shot(`send-question-${theme}`, true)
      }
      await corner.evaluate('for (const [node, text] of window.restoreFixtureText) node.data = text; true')
    }
    await checkpoint(`${mode}-answer`)
    const labels = mode === 'decline' ? decline : send
    const warningText = /Traga o Mexerica para a frente|Bring Mexerica to the front/u
    if (mode !== 'decline') await until('the visible approval can be clicked', () => corner.evaluate(`[
      ...document.querySelectorAll('button')
    ].some((button) => ${JSON.stringify(send)}.includes(button.textContent.trim()) && !button.disabled)`), 2000)
    let enter
    if (mode === 'decline' && index === 0) {
      await corner.observeControl([])
      execFileSync(process.env.CORNER_SEND_INPUT, ['key', '36'], { stdio: 'ignore' })
      const delivered = await corner.evaluate('window.cornerFixtureInput?.seen.enter === true')
      enter = { delivered, noSend: (await contains(corner, question)) && test.counts().posts === 0 }
      if (!enter.noSend) return { mode, asked: true, enter, expected: false, ...test.counts() }
      await bring('Finder', 'com.apple.finder')
    }
    let background
    if (mode === 'background') {
      await corner.observeControl(send)
      const first = await corner.nativePointer(send, true)
      const clicked = Boolean(first)
      const warned = clicked && await until('the native focus warning is shown', () =>
        contains(corner, warningText), 3500).then(() => true, () => false)
      background = { first, warned, finderStayedFront: isFinderActive(), posts: test.counts().posts, attempts: [] }
      returnTrace.push({ index, background })
      if (!warned || !background.finderStayedFront || background.posts !== 0)
        return { mode, background, expected: false, ...test.counts() }
      await corner.observeControl([])
      execFileSync(process.env.CORNER_SEND_INPUT, ['key', '49'], { stdio: 'ignore' })
      background.spaceBeforeReturn = await corner.evaluate('window.cornerFixtureInput?.seen.space === true')
      await bring(packagedApp, 'computer.mexerica.desktop')
      await corner.observeControl([])
      background.returnedAt = Date.now()
      await app.page.evaluate(() => {
        globalThis.cornerFixtureSpace = false
        window.addEventListener('keydown', (event) => {
          if (event.code === 'Space' && event.isTrusted) globalThis.cornerFixtureSpace = true
        }, { capture: true })
      })
      await panel.evaluate(`window.cornerFixtureSpace = false; window.addEventListener('keydown', (event) => {
        if (event.code === 'Space' && event.isTrusted) window.cornerFixtureSpace = true
      }, { capture: true })`)
      execFileSync(process.env.CORNER_SEND_INPUT, ['phrase'], { stdio: 'ignore' })
      background.phraseEndedAt = Date.now()
      background.spaceDeliveredToCard = await corner.evaluate('window.cornerFixtureInput?.seen.space === true')
      background.spaceDeliveredToApp = await app.page.evaluate(() => globalThis.cornerFixtureSpace === true)
      background.spaceDeliveredToBar = await panel.evaluate('window.cornerFixtureSpace === true')
      background.stillAsking = await contains(corner, question)
      background.postsAfterTyping = test.counts().posts
      if (!background.stillAsking || background.postsAfterTyping !== 0)
        return { mode, background, expected: false, ...test.counts() }
      for (let attempt = 0; attempt < 3; attempt++) {
        if (!await contains(corner, question) || test.counts().posts !== 0) break
        await corner.observeControl(labels)
        const finder = isFinderActive()
        const native = await corner.nativePointer(labels, true)
        await sleep(1000)
        const input = await corner.evaluate('window.cornerFixtureInput?.seen').catch(() => null)
        const asking = await contains(corner, question)
        const posts = test.counts().posts
        const events = native ? (await focusEvents()).filter(({ at }) => at >= native.at) : []
        const yes = events.filter(({ event }) => event === 'yes')
        const last = events.at(-1)
        const focusRefusal = yes.length === 1 && !yes[0].window && yes[0].active && yes[0].front
        background.attempts.push({ finder, native, input, asking, posts, yes, focusRefusal })
        if (!native || !input || posts !== 0 || !asking || finder) break
        if (yes.length > 0 ? !focusRefusal || !last?.window : input.down || input.click) break
      }
    } else {
      await corner.observeControl(labels)
    }
    if (background ? !background.attempts.at(-1)?.native : !(await corner.nativePointer(labels))) {
      return { mode, asked: true, answered: false, expected: false, ...test.counts() }
    }
    try {
      await until('final send state', async () =>
        (await contains(corner, notSent)) || (await contains(corner, unconfirmed)), 18_000)
    } catch {
      const stillAsking = await contains(corner, question).catch(() => false)
      const input = await corner.evaluate('window.cornerFixtureInput?.seen').catch(() => null)
      const focusWarning = await contains(corner, warningText).catch(() => false)
      return { mode, asked: true, answered: false, stillAsking, input, focusWarning, background, expected: false, ...test.counts() }
    }
    const status = (await contains(corner, unconfirmed)) ? 'unconfirmed' : 'not-sent'

    await sleep(400)
    const counts = test.counts()
    const expected = mode !== 'decline'
      ? status === 'unconfirmed' && counts.posts === 1 && counts.matches === 1
      : status === 'not-sent' && counts.posts === 0
    const input = await corner.evaluate('window.cornerFixtureInput?.seen').catch(() => null)
    if (mode === 'decline' && index === 0 && expected) {
      foreground.refusedWhileFinderFront = isFinderActive()
      await bring(packagedApp, 'computer.mexerica.desktop')
      await checkpoint('refused-history')
      refusedHistory = { opened: false, reopened: false, menuInvoked: false, menuObserved: false, keyAttempts: 0, posts: counts.posts }
      try {
        if (!(await corner.nativePointer(['Abrir página', 'Open page']))) throw new Error('open control not ready')
        await until('refused corner made a fresh GET', () => Promise.resolve(test.counts().gets > counts.gets), 6000)
        refusedHistory.opened = true
        try {
          const beforeMenu = await corner.evaluate('performance.timeOrigin')
          const beforeMenuGets = test.counts().gets
          execFileSync(process.env.CORNER_SEND_INPUT, ['reload-menu'], { stdio: 'ignore' })
          refusedHistory.menuInvoked = true
          await until('a reload was observed after using the menu', async () =>
            test.counts().gets > beforeMenuGets || await corner.evaluate(`performance.timeOrigin !== ${beforeMenu}`), 3200)
          refusedHistory.menuObserved = true
        } catch {}
        for (const code of ['15', '33', '30']) {
          execFileSync(process.env.CORNER_SEND_INPUT, ['shortcut', code], { stdio: 'ignore' })
          refusedHistory.keyAttempts++
        }
        await corner.pointer(['Parar', 'Stop']).catch(() => false)
        await corner.pointer(close).catch(() => false)
        const beforeReopen = test.counts().gets
        await type(panel, `Navegador no canto: abrir ${test.url}`)
        await until('refused site reopened in the corner', () =>
          Promise.resolve(test.counts().gets > beforeReopen), 6000)
        refusedHistory.reopened = true
      } catch {}
      refusedHistory.posts = test.counts().posts
    }

    let fresh
    if (mode === 'approve' && index === 0 && expected) {
      await checkpoint('approved-fresh-get')
      await corner.observeControl(['Abrir página', 'Open page'])
      const opened = await corner.nativePointer(['Abrir página', 'Open page'])
        .then(async (opened) => {
          if (!opened) return false
          await until('corner handed the page back', () => contains(corner, /Você está no controle|You’re in control|You are in control/u), 9000)
          return true
        }).catch(() => false)
      const after = test.counts()

      fresh = opened && after.gets > counts.gets && after.posts === counts.posts
    }
    return { mode, asked: true, full, answered: true, status,
      expected: expected && test.counts().posts === counts.posts &&
        (!refusedHistory || (refusedHistory.opened && refusedHistory.reopened &&
          refusedHistory.menuObserved && refusedHistory.keyAttempts === 3 && refusedHistory.posts === 0)) &&
        fresh !== false &&
        (!background || (!background.attempts.at(-1)?.finder && input?.down && input.up && input.click &&
          background.attempts.flatMap(({ yes }) => yes).filter(({ window, active, front }) =>
            window && active && front).length === 1)),
      fresh, input, enter, background,
      ...(fresh === false && { freshInput: await corner.evaluate('window.cornerFixtureInput?.seen').catch(() => null) }),
      ...test.counts() }
  } finally {
    if (mode === 'background') {
      const entry = returnTrace.find((entry) => entry.index === index)
      if (entry) entry.background.closingAt = Date.now()
    }
    const closed = await corner.pointer(close).catch(() => false)
    if (!closed) {
      await corner.pointer(['Parar', 'Stop']).catch(() => false)
      await sleep(150)
      await corner.pointer(close).catch(() => false)
    }
    guest?.close()
    corner.close()
    const trace = mode === 'background' && returnTrace.find((entry) => entry.index === index)
    if (trace) trace.background.postsAfterClose = test.counts().posts
  }
}

let site
let runner
let openedApp
const returnTrace = []

async function runCase(mode, index) {
  try {
    const result = await bounded(() => proof({ ...runner, site }, mode, index), 75)
    if (result.background && result.background.postsAfterClose !== 1) result.expected = false
    outcomes.push({ index, ...result })
  } catch {
    outcomes.push({ mode, index, expected: false, stage })
  }
  await checkpoint(stage)
}

try {
  await checkpoint()
  site = await startSendSite(checkpoint)
  runner = await startApp()
  await runCase('decline', 0)
  await runCase('approve', 0)
  for (let index = 0; index < required.background; index++) await runCase('background', index)
  await checkpoint('complete')
} catch (error) {
  failure = /^(?:not-disposable-mac|tunnel-[a-z-]+(?:-\d{3})?|app-[a-z-]+)$/u.test(error?.message)
    ? error.message : 'fixture-failed'
} finally {
  const counts = Object.fromEntries(Object.keys(required).map((mode) => {
    const group = outcomes.filter((item) => item.mode === mode)
    return [mode, { executed: group.length, passed: group.filter(({ expected }) => expected).length }]
  }))

  if (!failure && Object.entries(required).some(([mode, total]) => counts[mode].executed !== total))
    failure = 'incomplete-matrix'
  const focus = await focusEvents()
  await writeFile(join(artifacts, 'corner-cases.json'), `${JSON.stringify({
    stage, failure, counts, outcomes, returnTrace, focus,
  }, null, 2)}\n`)
  runner?.panel.close()
  await openedApp?.browser.close().catch(() => {})
  await quitApp().catch(() => {})
  await stopAll()
  site?.close()
}
if (failure || outcomes.some(({ expected }) => !expected)) process.exitCode = 1
