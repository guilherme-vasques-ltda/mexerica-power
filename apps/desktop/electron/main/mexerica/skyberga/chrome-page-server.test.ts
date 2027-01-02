import assert from 'node:assert/strict'
import test from 'node:test'

import { pairChromePage } from '../../../../chrome-extension/mexerica/page-link.ts'
import {
  exportPagePublicKey,
  importPagePublicKey,
  pageKeyPair,
  pageVerifier,
  signPageMessage,
} from '../../../../shared/mexerica/skyberga-chrome-wire.ts'
import { EXTENSION_ORIGIN } from '../chrome-agent/pairing.ts'
import { chromePageServer } from './chrome-page-server.ts'

test('only the separately paired browser receives or answers the page command', async (t) => {
  const app = await pageKeyPair()
  const browser = await pageKeyPair()
  const server = await chromePageServer(app, () => {}, 15)

  t.after(() => server.close())
  const code = server.invite(async () => true)

  assert.ok(code)
  const base = `http://127.0.0.1:${code.port}/v1/`
  const post = (path: string, data: unknown, token?: string, origin = EXTENSION_ORIGIN) =>
    fetch(base + path, {
      method: 'POST',
      body: JSON.stringify(data),
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(token && { Authorization: `Bearer ${token}` }),
      },
    })
  const installation = 'example-extension'
  const hello = {
    version: 1,
    secret: code.secret,
    installation,
    publicKey: await exportPagePublicKey(browser.publicKey),
  }

  assert.equal((await post('page/pair', hello, undefined, 'https://example.test')).status, 403)
  assert.equal((await post('pair', hello)).status, 403)
  assert.equal((await post('page/pair', { ...hello, secret: 'wrong' })).status, 403)
  const response = await post('page/pair', hello)

  assert.equal(response.status, 200)
  assert.equal((await post('page/pair', hello)).status, 403)
  const { token, publicKey } = (await response.json()) as { token: string; publicKey: string }
  const peer = await importPagePublicKey(publicKey)

  assert.ok(peer)
  const scope = {
    request: 'human-request',
    tabId: 1,
    documentId: 'first-page',
    origin: 'https://example.test',
  }
  const verify = pageVerifier(peer, { ...scope, installation, kind: 'command' })
  let notify = () => {}
  const ready = new Promise<void>((resolve) => {
    notify = resolve
  })
  let allowed = false

  assert.equal(
    server.begin(scope, () => allowed, notify),
    null,
  )
  allowed = true
  const exchange = server.begin(scope, () => allowed, notify)

  assert.ok(exchange)
  const result = exchange.call({ kind: 'read' }, new AbortController().signal)

  await ready
  assert.equal((await post('page/poll', {})).status, 403)
  const poll = await post('page/poll', {}, token)

  assert.equal(poll.status, 200)
  const command = await verify(await poll.json())

  assert.ok(command)
  assert.equal((await post('page/poll', {}, token)).status, 204)
  const proof = await signPageMessage(browser.privateKey, {
    ...command,
    kind: 'result',
    data: true,
  })

  assert.equal((await post('page/answer', proof, token)).status, 204)
  assert.deepEqual(await result, { state: 'answered', data: true })
  assert.equal((await post('page/answer', proof, token)).status, 409)
  assert.equal((await post('page/disconnect', {}, token)).status, 204)
  assert.equal((await post('page/poll', {}, token)).status, 403)
})

test('the extension link verifies and answers each opted-in command at most once', async (t) => {
  const app = await pageKeyPair()
  const browser = await pageKeyPair()
  const server = await chromePageServer(app)

  t.after(() => server.close())
  const code = server.invite(async () => true)
  const { signal } = new AbortController()

  assert.ok(code)
  const link = await pairChromePage(
    `${code.port}.${code.secret}`,
    'example-extension',
    browser,
    signal,
    async (port, path, data, token, signal) => {
      assert.equal(port, code.port)
      const response = await fetch(`http://127.0.0.1:${port}/v1/${path}`, {
        method: 'POST',
        signal,
        body: JSON.stringify({ ...data, version: 1 }),
        headers: {
          Origin: EXTENSION_ORIGIN,
          'Content-Type': 'application/json',
          ...(token && { Authorization: `Bearer ${token}` }),
        },
      })

      assert.equal(response.ok, true)

      return response.status === 204 ? undefined : await response.json()
    },
  )

  assert.ok(link)
  const scope = {
    request: 'human-request',
    tabId: 7,
    documentId: 'page-in-front',
    origin: 'https://example.test',
  }
  let notify = () => {}
  const ready = new Promise<void>((resolve) => {
    notify = resolve
  })
  const exchange = server.begin(scope, () => true, notify)

  assert.ok(exchange)
  const waiting = link.poll(signal)
  const answer = exchange.call({ kind: 'read' }, signal)

  await ready
  const wire = await waiting
  const command = await link.verifier(scope)(wire)

  assert.ok(command)
  assert.equal(await link.verifier(scope)(wire), undefined)
  assert.equal(await link.answer({ ...command }, true, signal), false)
  assert.equal(await link.answer(command, true, signal), true)
  assert.equal(await link.answer(command, true, signal), false)
  assert.deepEqual(await answer, { state: 'answered', data: true })
  const queued = new Promise<void>((resolve) => {
    notify = resolve
  })
  const next = server.begin(scope, () => true, notify)

  assert.ok(next)
  const missed = next.call({ kind: 'read' }, signal)

  await queued
  assert.ok(await link.poll(signal))
  server.stop()
  assert.deepEqual(await missed, { state: 'unknown' })
  assert.equal(
    server.begin(scope, () => true, notify),
    null,
  )
  await link.disconnect()
  assert.equal(
    server.begin(scope, () => true, notify),
    null,
  )
})
