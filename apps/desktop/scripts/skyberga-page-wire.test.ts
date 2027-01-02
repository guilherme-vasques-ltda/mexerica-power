import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  pageKeyPair,
  pageVerifier,
  signPageMessage,
} from '../shared/mexerica/skyberga-chrome-wire.ts'

test('page envelopes are only accepted from the paired key in their own request and direction', async () => {
  const desktop = await pageKeyPair()
  const other = await pageKeyPair()
  const scope = {
    installation: 'profile-a',
    request: 'work-1',
    kind: 'command',
    tabId: 6,
    documentId: 'first-page',
    origin: 'https://example.test',
  } as const
  const verify = pageVerifier(desktop.publicKey, scope, () => 5000)
  const message = {
    ...scope,
    commandId: 'step-one',
    sequence: 1,
    expires: 6000,
    data: { op: 'read' },
  }

  assert.equal(desktop.privateKey.extractable, false)
  assert.equal(await verify(await signPageMessage(other.privateKey, message)), undefined)
  for (const change of [
    { request: 'other' },
    { installation: 'profile-b' },
    { tabId: 7 },
    { documentId: 'next-page' },
    { origin: 'https://other.test' },
    { expires: 5000 },
    { expires: 90_000 },
    { sequence: 0 },
  ]) {
    assert.equal(
      await verify(await signPageMessage(desktop.privateKey, { ...message, ...change })),
      undefined,
    )
  }
  const result = await signPageMessage(desktop.privateKey, { ...message, kind: 'result' })
  const reply = pageVerifier(desktop.publicKey, { ...scope, kind: 'result' }, () => 5000)

  assert.equal(await verify(result), undefined)
  assert.equal(await reply(result), undefined)
  assert.equal(await reply(result, 'step-two'), undefined)
  assert.deepEqual(await reply(result, 'step-one'), { ...message, kind: 'result' })
  const wire = await signPageMessage(desktop.privateKey, message)
  const copies = await Promise.all([verify(wire), verify(wire)])

  assert.deepEqual(copies.find(Boolean), message)
  assert.equal(copies.filter(Boolean).length, 1)
  assert.equal(await verify(wire), undefined)
})
