import assert from 'node:assert/strict'
import test from 'node:test'

import {
  pageKeyPair,
  pageVerifier,
  signPageMessage,
} from '../../../../shared/mexerica/skyberga-chrome-wire.ts'
import { chromePageExchange } from './chrome-page-exchange.ts'

const scope = {
  installation: 'example-extension',
  request: 'human-request',
  tabId: 17,
  documentId: 'example-document',
  origin: 'https://example.test',
}

async function fixture() {
  const app = await pageKeyPair()
  const browser = await pageKeyPair()
  let ready = () => {}
  const delivered = new Promise<void>((resolve) => {
    ready = resolve
  })
  const exchange = chromePageExchange(scope, app.privateKey, browser.publicKey, ready)
  const verify = pageVerifier(app.publicKey, { ...scope, kind: 'command' })

  return { exchange, browser, ready: delivered, verify }
}

test('hands a command out once and accepts only its answer from the expected browser key', async () => {
  const { exchange, ready, verify, browser } = await fixture()
  const result = exchange.call({ kind: 'read' }, new AbortController().signal)

  await ready
  const command = await verify(exchange.poll())

  assert.ok(command)
  assert.equal(exchange.poll(), undefined)
  const answered = { ...command, kind: 'result' as const, data: { status: 'observed' } }
  const other = await pageKeyPair()

  assert.equal(await exchange.answer(await signPageMessage(other.privateKey, answered)), false)
  assert.equal(
    await exchange.answer(
      await signPageMessage(browser.privateKey, {
        ...answered,
        origin: 'https://other.test',
      }),
    ),
    false,
  )
  const wire = await signPageMessage(browser.privateKey, answered)

  assert.equal(await exchange.answer(wire), true)
  assert.deepEqual(await result, { state: 'answered', data: answered.data })
  assert.equal(await exchange.answer(wire), false)
})

test('losing an answer after handing out the command closes the exchange', async () => {
  const { exchange, ready } = await fixture()
  const abort = new AbortController()
  const result = exchange.call({ kind: 'press' }, abort.signal)

  await ready
  assert.ok(exchange.poll())
  abort.abort()

  assert.deepEqual(await result, { state: 'unknown' })
  assert.equal(exchange.poll(), undefined)
  assert.deepEqual(await exchange.call({ kind: 'press' }, new AbortController().signal), {
    state: 'unknown',
  })
})

test('revoking a queued command before the browser polls never hands it out', async () => {
  const { exchange, ready } = await fixture()
  const result = exchange.call({ kind: 'press' }, new AbortController().signal)

  await ready
  exchange.close()

  assert.equal(exchange.poll(), undefined)
  assert.deepEqual(await result, { state: 'not_sent' })
})
