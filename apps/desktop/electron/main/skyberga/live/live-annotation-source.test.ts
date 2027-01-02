// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { annotationIntent } from '../../mexerica/skyberga/annotations/intent.ts'
import { createLiveHandoff } from './live-handoff.ts'

const grant = {
  sessionId: 'live',
  generation: 1,
  userId: 'user',
  conversationId: 'conversation',
  deviceId: 'desktop',
  mode: 'show',
} as const
const request = 'escreva olá na tela'
const wantsInk = (text: string) => annotationIntent(text)?.kind === 'write'

function source() {
  const handoff = createLiveHandoff({
    send: () => true,
    steps: { subscribe: () => () => {}, current: () => null },
    tell: () => true,
    session: () => grant.sessionId,
    waitMs: 0,
  })
  const signal = new AbortController()

  return { handoff, signal, take: () => handoff.takeDrawing(grant, signal.signal, wantsInk) }
}

test('only fresh microphone words authorize one drawing', async () => {
  const { handoff, take } = source()

  handoff.hear('model', request)
  assert.equal(await take(), null)
  handoff.hear('user', 'o que é isto?')
  assert.equal(await take(), null)
  handoff.forget()
  handoff.hear('user', 'escreva olá')
  handoff.hear('user', request)
  assert.deepEqual(await Promise.all([take(), take()]), [request, null])
  handoff.hear('user', request)
  assert.equal(await take(), null)
  assert.equal(handoff.drawingOnly(wantsInk), true)
  handoff.hear('model', 'Escrevi')
  handoff.hear('user', 'bom dia')
  assert.equal(handoff.drawingOnly(wantsInk), false)
})

test('a response, a reset, an aborted stream, or a different session denies ink', async () => {
  const { handoff, take, signal } = source()

  handoff.hear('user', request)
  handoff.hear('model', 'Olá')
  assert.equal(await take(), null)
  handoff.hear('user', request)
  handoff.forget()
  assert.equal(await take(), null)
  handoff.hear('user', request)
  assert.equal(
    await handoff.takeDrawing({ ...grant, sessionId: 'new-live' }, signal.signal, wantsInk),
    null,
  )
  signal.abort()
  assert.equal(await take(), null)
})
