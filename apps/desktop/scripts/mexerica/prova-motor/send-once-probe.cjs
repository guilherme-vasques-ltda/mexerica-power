const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { randomUUID, X509Certificate } = require('node:crypto')
const { readFileSync, mkdirSync } = require('node:fs')
const { writeFile } = require('node:fs/promises')
const { createServer } = require('node:https')
const { once } = require('node:events')
const { join } = require('node:path')
const { app, BrowserWindow, session } = require('electron')
const { setTimeout: sleep } = require('node:timers/promises')
const { attempt, deliveryState, visibleHeaders } = require('./send-once-transport.cjs')

const modeIndex = process.argv.findIndex((arg) => ['--suite', '--crash', '--recover'].includes(arg))
const [command, work, output, originChild, ticketChild, stopAt] = process.argv.slice(modeIndex)
const firstCert = readFileSync(join(work, 'first.crt'))
const nextCert = readFileSync(join(work, 'next.crt'))
const firstKey = readFileSync(join(work, 'first.key'))
const nextKey = readFileSync(join(work, 'next.key'))
const pin = new X509Certificate(firstCert).fingerprint256
const message = 'Synthetic invitation to a conversation, not a real message.'
const recipient = 'Fixture recipient'
const userData = join(work, command === '--suite' ? 'suite' : `test-${ticketChild}`)

mkdirSync(userData, { recursive: true, mode: 0o700 })
app.setPath('userData', userData)
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

const knownHeaders = (headers) => Object.fromEntries(visibleHeaders.map((k) => [k, headers[k] ?? null]))
const normalizeHeaders = (headers) => Object.fromEntries(
  Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]),
)
const getBody = (items) => items?.every((item) => Buffer.isBuffer(item.bytes))
  ? Buffer.concat(items.map(({ bytes }) => bytes))
  : null

function fixture(title, button, target, mode) {
  return `<!doctype html><meta charset="utf-8"><title>Send fixture</title>
<form method="post" action="${target}" enctype="application/x-www-form-urlencoded">
<fieldset><legend>${title}</legend>
<label>Message for <input name="recipient" value="${recipient}"></label>
<label>Message <textarea name="message" rows="12"></textarea></label>
${mode === 'extra-visible' ? '<label>Another value <input name="extra" value="unshown fixture data"></label>' : ''}
<input type="hidden" name="fixture" value="original">
<button id="send">${button}</button></fieldset></form>
<div id="ordinary"></div><output></output>
<script>
const form = document.querySelector('form')
const mode = ${JSON.stringify(mode)}
if (mode === 'recipient-missing') form.elements.recipient.value = ''
if (mode === 'changed') form.addEventListener('formdata', e => e.formData.set('message','different'))
if (mode === 'second') {
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    form.submit()
    form.elements.message.value = 'changed by the second submit'
    form.submit()
  })
}
if (mode === 'hidden') form.addEventListener('formdata', e => e.formData.set('fixture','new'))
const labels = ['Next','Back','Previous','Search','Find','Save draft','Edit','Clear','Add','Close','Show details','Expand','Collapse','Filter','Sort','Copy','Print','Preview','Refresh','Zoom']
for (const label of labels) {
  const ordinary = document.createElement('button')
  ordinary.type = 'button'
  ordinary.textContent = label
  ordinary.onclick = () => document.querySelector('output').value = label
  document.querySelector('#ordinary').append(ordinary)
}
</script>`
}

function startGuest(origin) {
  const own = session.fromPartition(randomUUID(), { cache: false })
  const win = new BrowserWindow({ show: false, webPreferences: { session: own, sandbox: true, contextIsolation: true } })
  let certificate

  own.setCertificateVerifyProc((details, reply) => {
    const actual = new X509Certificate(details.certificate.data).fingerprint256
    const allowed = details.hostname === new URL(origin).hostname && actual === pin

    if (allowed) certificate = actual
    reply(allowed ? 0 : -2)
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  return { own, win, acceptedCertificate: () => certificate }
}

async function until(check, label, timeout = 2500) {
  const started = Date.now()

  while (Date.now() - started < timeout) {
    const result = await check()
    if (result) return result
    await sleep(20)
  }
  throw new Error(label)
}

const read = (win, text) => win.webContents.executeJavaScriptInIsolatedWorld(1104, [{ code: text }])
const hidden = `(JSON.stringify([...document.querySelectorAll('form input[type=hidden]')].map(x => [x.name,x.value])))`

async function makeQuestion() {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } })
  const sheet = `<main><p id="site"></p><p id="people"></p><p id="text"></p>
<button id="more">Ver tudo</button><button id="no">Não enviar</button><button id="yes">Enviar</button></main>`

  await win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(sheet)}`)
  return {
    async ask({ domain, recipient: recipients, message: value }, decision) {
      const people = Array.isArray(recipients) ? recipients : [recipients]
      const result = await read(win, `(() => {
        const site = document.querySelector('#site')
        const people = document.querySelector('#people')
        const text = document.querySelector('#text')
        const more = document.querySelector('#more')
        const yes = document.querySelector('#yes')
        const no = document.querySelector('#no')
        const full = ${JSON.stringify(value)}
        const characters = Array.from(full)
        const excess = Math.max(0, characters.length - 160)
        let answer
        site.textContent = ${JSON.stringify(domain)}
        people.textContent = ${JSON.stringify(people.join(' · '))}
        text.textContent = excess ? characters.slice(0, 160).join('') + '… (' + excess + ' a mais)' : full
        more.hidden = !excess
        yes.disabled = Boolean(excess)
        more.onclick = () => { text.textContent = full; more.hidden = true; yes.disabled = false }
        yes.onclick = () => { answer = true }
        no.onclick = () => { answer = false }
        const expanded = Boolean(excess && yes.disabled && text.textContent.includes(String(excess)))
        if (excess) more.click()
        ${decision ? 'yes.click()' : 'no.click()'}
        return { site: site.textContent, people: people.textContent, text: text.textContent, expanded, answer }
      })()`)

      assert.equal(result.site, domain)
      assert.equal(result.people, people.join(' · '))
      assert.equal(result.text, value)
      assert.equal(result.expanded, Array.from(value).length > 160)
      assert.equal(result.answer, decision)
      return result.answer
    },
    destroy: () => win.destroy(),
  }
}

async function snapshot(win, path) {
  const before = await read(win, hidden)
  await read(win, `void (document.querySelector('textarea').value = ${JSON.stringify(message)})`)
  const facts = await read(win, `(() => {
    const form = document.querySelector('form')
    const fields = [...form.elements].filter(x => x.name && !x.disabled)
    if (fields.some(x => x.type !== 'hidden' && !['message','recipient'].includes(x.name) && x.value)) return null
    return {
      button: document.querySelector('#send').textContent,
      title: form.querySelector('legend').textContent,
      recipient: form.elements.recipient.value,
      message: form.elements.message.value,
      domain: new URL(form.action).hostname,
      action: form.action,
      body: new URLSearchParams(fields.map(x => [x.name,x.value])).toString()
    }
  })()`)

  assert.equal(await read(win, hidden), before)
  if (!facts || !facts.recipient || !facts.message || new URL(facts.action).pathname !== path) return null
  return { ...facts, before }
}

async function capture(guest, approved) {
  const { own, win } = guest
  const found = new Map()
  let captured
  let more = false
  let finished = false

  if (await read(win, hidden) !== approved.before) return null
  own.webRequest.onBeforeRequest((request, reply) => {
    const eligible = !finished && request.method === 'POST' &&
      request.resourceType === 'mainFrame' && request.webContentsId === win.webContents.id &&
      request.url === approved.action

    if (eligible) {
      if (found.size) more = true
      found.set(request.id, getBody(request.uploadData))
    }
    reply({ cancel: !eligible })
  })
  own.webRequest.onBeforeSendHeaders((request, reply) => {
    if (!finished && found.has(request.id)) {
      const headers = normalizeHeaders(request.requestHeaders)
      const type = headers['content-type']?.split(';')[0]

      if (captured) more = true
      captured = { body: found.get(request.id), headers, type }
    }
    reply({ cancel: true })
  })
  await read(win, `void setTimeout(() => document.getElementById('send').click(), 0)`)
  await until(() => captured, 'the recorder did not see the form').catch(() => {})
  await sleep(75)
  finished = true

  if (more || found.size !== 1 || captured?.type !== 'application/x-www-form-urlencoded' ||
    captured.body?.toString() !== approved.body) return null
  return captured
}

async function safeFreshPage(guest, origin) {
  guest.own.webRequest.onBeforeRequest((request, reply) => reply({ cancel: request.method !== 'GET' }))
  guest.own.webRequest.onBeforeSendHeaders((_request, reply) => reply({}))
  await guest.win.loadURL(`${origin}/safe`)
  guest.win.webContents.navigationHistory.clear()
  assert.equal(guest.win.webContents.navigationHistory.canGoBack(), false)
  assert.equal(guest.win.webContents.navigationHistory.canGoForward(), false)
}

async function keys(guest) {
  const { win } = guest
  const pressed = new Set()
  const history = win.webContents.navigationHistory
  const before = (_e, input) => {
    if (input.type !== 'keyDown' || !input.meta) return
    const key = input.key.toLowerCase()
    if (key === 'r') win.webContents.reload()
    else if (key === '[' && history.canGoBack()) history.goBack()
    else if (key === ']' && history.canGoForward()) history.goForward()
    if (['r', '[', ']'].includes(key)) pressed.add(key)
  }

  win.webContents.on('before-input-event', before)
  win.show()
  win.focus()
  for (const keyCode of ['R', '[', ']']) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['meta'] })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['meta'] })
    await sleep(150)
  }
  win.webContents.off('before-input-event', before)
  return pressed.size
}

async function child() {
  const port = Number(new URL(originChild).port)
  const path = `/send/${ticketChild}/normal`
  const guest = startGuest(originChild)

  if (command === '--recover') {
    const state = await deliveryState(work, ticketChild)

    await safeFreshPage(guest, originChild)
    const pressed = await keys(guest)

    assert.equal(guest.win.webContents.getURL(), `${originChild}/safe`)
    console.log(`@recover:${state}:${pressed}`)
    guest.win.destroy()
    return
  }
  await guest.win.loadURL(`${originChild}/form/${ticketChild}/normal`)
  const approved = await snapshot(guest.win, path)
  assert.ok(approved)
  const request = await capture(guest, approved)
  assert.ok(request)
  await attempt({ root: work, ticket: ticketChild, approved: true, port, trust: [firstCert, nextCert],
    pin: guest.acceptedCertificate(), path, ...request, checkpoint: async (phase) => {
      if (phase !== stopAt) return
      console.log(`@stop:${phase}`)
      await sleep(60_000)
    },
  })
  throw new Error('crash test was not stopped')
}

function startChild(args) {
  const localFlags = process.platform === 'linux' ? ['--no-sandbox'] : []
  const child = spawn(process.execPath, [...localFlags, __filename, ...args], { stdio: ['ignore', 'pipe', 'ignore'] })
  let signals = ''
  child.stdout.on('data', (chunk) => { signals += chunk })
  return { child, signal: (marker) => signals.includes(marker), text: () => signals }
}

async function suite() {
  const received = new Map()
  const records = new Map()
  const receivedHeaders = new Map()
  const baseline = { headers: undefined }
  const other = [
    ['Team invitation', 'Enviar'], ['Share a file', 'Enviar'], ['Transfer money', 'Enviar'],
    ['Donation', 'Enviar'], ['Newsletter subscription', 'Enviar'], ['Change email', 'Change email'],
    ['Reset password', 'Request password'], ['Delete account', 'Delete account'],
    ['Cancel plan', 'Cancel plan'], ['Approve request', 'Approve'],
  ]
  const server = createServer({ key: firstKey, cert: firstCert }, async (request, response) => {
    if (request.method === 'GET' && request.url === '/safe') return response.end('<p>Fresh GET</p>')
    if (request.method === 'GET' && request.url.startsWith('/form/')) {
      const [, , ticket, mode] = request.url.split('/')
      const excluded = other.find((_, index) => mode === `other-${index}`)

      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Referrer-Policy': 'origin',
        'Set-Cookie': 'fixture=opaque; Path=/; HttpOnly; Secure; SameSite=Lax' })
      return response.end(fixture(excluded?.[0] ?? 'Send a message', excluded?.[1] ?? 'Send',
        `/send/${ticket}/${mode}`, mode))
    }
    if (request.method !== 'POST' || !request.url.startsWith('/send/')) return response.writeHead(404).end()
    const [, , ticket, mode] = request.url.split('/')

    received.set(ticket, (received.get(ticket) ?? 0) + 1)
    let body = ''
    try { for await (const chunk of request) body += chunk } catch { return }
    if (!body) return
    records.set(ticket, [...(records.get(ticket) ?? []), body])
    receivedHeaders.set(ticket, normalizeHeaders(request.headers))
    if (mode === 'native') baseline.headers = normalizeHeaders(request.headers)
    if (mode === 'no-headers') return response.destroy()
    if (mode === 'partial-receipt') {
      response.writeHead(200, { 'Content-Length': 64 })
      response.write('partial')
      setTimeout(() => response.destroy(), 20)
      return
    }
    if (mode === 'retry-code') return response.writeHead(421).end()
    response.writeHead(204).end()
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const port = server.address().port
  const origin = `https://127.0.0.1:${port}`
  const result = { approved: 0, refused: 0, ordinary: 0, nonMessages: 0, changed: 0, keys: 0, unclear: 0,
    reopens: 0, crashes: {}, certificate: false, matchedHeaders: false, displayedWholeQuestion: false }
  const save = () => writeFile(join(output, 'send-once-mac.json'), `${JSON.stringify(result, null, 2)}\n`)

  const openCase = async (mode) => {
    const ticket = randomUUID()
    const path = `/send/${ticket}/${mode}`
    const guest = startGuest(origin)

    await guest.win.loadURL(`${origin}/form/${ticket}/${mode}`)
    const approved = await snapshot(guest.win, path)

    assert.ok(approved)
    return { ticket, path, guest, approved }
  }
  const question = await makeQuestion()
  try {
    const { careOf } = await import('../../../electron/main/mexerica/skyberga/careful-labels.ts')
    const { sendsForm, unsaidEffect } = await import('../../../electron/main/mexerica/skyberga/form-buttons.ts')
    const offer = async (evidence, answer) => {
      if (!evidence?.recipient || !evidence.message || !sendsForm(evidence.button)) return 'manual'
      const signals = `${evidence.title} ${evidence.button} ${new URL(evidence.action).pathname}`.toLowerCase()
      const effect = careOf(signals)

      if (effect.deletes || effect.pays || effect.signs || effect.trashes ||
        /\b(?:invitation|share|transfer|donation|subscription|email|password|cancel|approv\w*)\b/u.test(signals))
        return 'manual'
      return question.ask(evidence, answer)
    }
    const native = await openCase('native')

    await read(native.guest.win, `void setTimeout(() => document.getElementById('send').click(), 0)`)
    await until(() => baseline.headers, 'Chromium baseline not written')
    native.guest.win.destroy()
    for (const mode of ['normal', 'no-headers', 'partial-receipt', 'retry-code']) {
      for (let i = 0; i < 5; i++) {
        const current = await openCase(mode)
        const { ticket, path, guest, approved } = current
        assert.equal(await offer(approved, true), true)
        const captured = await capture(guest, approved)

        assert.ok(captured)
        assert.equal(received.get(ticket), undefined)
        assert.deepEqual(knownHeaders(captured.headers), knownHeaders(baseline.headers))
        result.matchedHeaders = true
        assert.equal(await attempt({ root: work, ticket, approved: true, port,
          trust: [firstCert, nextCert], pin: guest.acceptedCertificate(), path, ...captured }), 'unknown')
        assert.equal(await attempt({ root: work, ticket, approved: true, port,
          trust: [firstCert, nextCert], pin: guest.acceptedCertificate(), path, ...captured }), 'blocked')
        assert.deepEqual(records.get(ticket), [approved.body])
        assert.deepEqual(knownHeaders(receivedHeaders.get(ticket)), knownHeaders(baseline.headers))
        assert.equal(received.get(ticket), 1)
        result.approved++
        if (i === 0 && mode === 'normal') {
          await safeFreshPage(guest, origin)
          result.keys = await keys(guest)
          assert.equal(result.keys, 3)
          assert.equal(received.get(ticket), 1)
          assert.equal(guest.win.webContents.getURL(), `${origin}/safe`)
        }
        guest.win.destroy()
        await save()
      }
    }
    const refused = await openCase('normal')
    for (let i = 0; i < 20; i++) {
      const ticket = randomUUID()

      const approved = await offer(refused.approved, false)
      assert.equal(await attempt({ root: work, ticket, approved,
        path: `/send/${ticket}/normal`, body: Buffer.from(refused.approved.body) }), 'blocked')
      assert.equal(received.get(ticket), undefined)
      result.refused++
    }
    const labels = await read(refused.guest.win, `[...document.querySelectorAll('#ordinary button')].map(x=>x.textContent)`)
    for (const label of labels) {
      assert.equal(await unsaidEffect({ ends: null, said: {}, step: { action: 'click', args: {} },
        selector: { role: 'AXButton', redactedLabel: label } }, async () => null), false)
      assert.equal(await read(refused.guest.win,
        `(() => { const button = [...document.querySelectorAll('#ordinary button')].find(x=>x.textContent===${JSON.stringify(label)});button.click();return document.querySelector('output').value })()`), label)
      result.ordinary++
    }
    assert.equal(received.get(refused.ticket), undefined)
    refused.guest.win.destroy()
    const idn = new URL('https://exämple.test').hostname

    assert.match(idn, /^xn--/u)
    assert.equal(await question.ask({ domain: idn, recipient: ['Fixture A', 'Fixture B'],
      message: 'Long synthetic preview. '.repeat(12) }, true), true)
    result.displayedWholeQuestion = true
    for (let index = 0; index < other.length; index++) {
      const { ticket, guest, approved } = await openCase(`other-${index}`)

      assert.equal(await offer(approved, true), 'manual')
      assert.equal(received.get(ticket), undefined)
      result.nonMessages++
      guest.win.destroy()
    }
    for (const mode of ['extra-visible', 'recipient-missing']) {
      const ticket = randomUUID()
      const guest = startGuest(origin)

      await guest.win.loadURL(`${origin}/form/${ticket}/${mode}`)
      assert.equal(await offer(await snapshot(guest.win, `/send/${ticket}/${mode}`), true), 'manual')
      assert.equal(received.get(ticket), undefined)
      result.unclear++
      guest.win.destroy()
    }
    for (const mode of ['changed', 'second', 'hidden']) {
      const { ticket, guest, approved } = await openCase(mode)

      assert.equal(await capture(guest, approved), null, mode)
      assert.equal(received.get(ticket), undefined)
      result.changed++
      guest.win.destroy()
    }
    await save()
    const changed = await openCase('normal')
    const captured = await capture(changed.guest, changed.approved)

    assert.ok(captured)
    server.setSecureContext({ key: nextKey, cert: nextCert })
    assert.equal(await attempt({ root: work, ticket: changed.ticket, approved: true, port,
      trust: [firstCert, nextCert], pin: changed.guest.acceptedCertificate(), path: changed.path, ...captured }), 'not-sent')
    assert.equal(received.get(changed.ticket), undefined)
    result.certificate = true
    changed.guest.win.destroy()
    server.setSecureContext({ key: firstKey, cert: firstCert })
    await save()
    for (const moment of ['yes', 'headers', 'partial']) {
      const ticket = randomUUID()
      const stopped = startChild(['--crash', work, output, origin, ticket, moment])
      const exited = once(stopped.child, 'exit')

      try {
        await until(() => stopped.signal(`@stop:${moment}`), `app did not reach ${moment}`, 12000)
      } finally {
        stopped.child.kill('SIGKILL')
        await exited
      }
      const prior = received.get(ticket) ?? 0
      const reopened = startChild(['--recover', work, output, origin, ticket])
      const [code] = await once(reopened.child, 'exit')

      assert.equal(code, 0)
      assert.ok(reopened.signal(`@recover:${moment === 'partial' ? 'unknown' : 'not-sent'}:3`))
      assert.equal(received.get(ticket) ?? 0, prior)
      assert.equal(records.has(ticket), false)
      result.reopens++
      result.crashes[moment] = moment === 'partial' ? 'unknown' : 'not-sent'
      await save()
    }
    console.log('Mac send fixture checks completed')
  } finally {
    question.destroy()
    await save()
    server.closeAllConnections()
    server.close()
  }
}

app.whenReady()
  .then(command === '--suite' ? suite : child)
  .then(() => app.exit(0))
  .catch(error => {
    console.error('Fixture failed:', error.message.split('\n')[0])
    app.exit(1)
  })
