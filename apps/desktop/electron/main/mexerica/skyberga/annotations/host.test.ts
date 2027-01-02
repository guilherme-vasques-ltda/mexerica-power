// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { onAnnotation } from './host.ts'

function windowFixture(inkOn: boolean) {
  const grant = { mode: 'act' }
  const frame = { x: 18, y: 42, width: 390, height: 205 }
  const surface = { identity: 'opened', appPid: 3, windowId: 7, windowFrame: frame }
  const signal = new AbortController()
  const calls: string[] = []
  const replies: string[] = []
  const paintings: unknown[] = []
  let protectedField = false
  let duplicate = false
  let reads = 0
  let addButton = false
  const ticket = { frameId: 'frame', windowId: 7, frameSize: { width: 390, height: 205 } }
  const core = {
    annotationHudBounds: () => null,
    controller: { grant: () => grant, signalFor: () => signal.signal },
    current: () => true,
    values: () => ({ enabled: true, quick: { enabled: true, instant: true, ink: inkOn } }),
    hold: { current: () => null },
    lookInFront: async () => surface,
    runtime: {
      checkCapture: () => ({ kind: 'allowed', surface }),
    },
    driver: {
      snapshot: async () => ({
        surfaceIdentity: surface.identity,
        windowFrame: frame,
        nodes: [
          { role: 'AXButton', title: 'Salvar', frame: { x: 203, y: 194, width: 96, height: 26 } },
          ...(duplicate
            ? [
                {
                  role: 'AXButton',
                  title: 'Salvar',
                  frame: { x: 51, y: 194, width: 96, height: 26 },
                },
              ]
            : []),
          ...(protectedField ? [{ role: 'AXSecureTextField' }] : []),
          ...(++reads > 1 && addButton
            ? [
                {
                  role: 'AXButton',
                  title: 'Pagar',
                  frame: { x: 200, y: 155, width: 80, height: 30 },
                },
              ]
            : []),
        ],
      }),
    },
    chat: { localAnswer: (answer: string) => replies.push(answer) > 0 },
    ink: {
      issue: async () => {
        calls.push('ticket')

        return ticket
      },
      signalForFrame: () => signal.signal,
      submit: async (request: { ops: unknown }) => {
        calls.push('draw')
        paintings.push(request.ops)

        return { ok: true, drawnIds: ['step'] }
      },
    },
  } as unknown as Parameters<typeof onAnnotation>[0]

  return {
    core,
    calls,
    replies,
    paintings,
    revealButton: () => {
      addButton = true
    },
    duplicate: () => {
      duplicate = true
    },
    protect: () => {
      protectedField = true
    },
  }
}

test('an explanation in Act stays local whether drawings are enabled or disabled', async (t) => {
  t.mock.property(process, 'platform', 'darwin')
  for (const inkOn of [true, false]) {
    const w = windowFixture(inkOn)
    const explanation = await onAnnotation(w.core, 'Explique esta tela')

    assert.equal(explanation?.ok, true)
    assert.deepEqual(w.replies, ['1. Botão. Na tela, o botão diz “Salvar”.'])
    assert.deepEqual(w.calls, inkOn ? ['ticket', 'draw'] : [])
  }
})

test('a protected field prevents even a local written explanation', async (t) => {
  t.mock.property(process, 'platform', 'darwin')
  const w = windowFixture(false)

  w.protect()
  assert.equal((await onAnnotation(w.core, 'Explique esta tela'))?.ok, false)
  assert.deepEqual(w.calls, [])
  assert.deepEqual(w.replies, [])
})

test('the named item supplies geometry but never replaces the literal note', async (t) => {
  t.mock.property(process, 'platform', 'darwin')
  const w = windowFixture(true)
  const shown = await onAnnotation(w.core, 'Escreva “Confira isso” perto de “Salvar”')

  assert.equal(shown?.ok, true)
  assert.deepEqual(w.paintings, [[{ op: 'text', x: 185, y: 113, text: 'Confira isso' }]])
  assert.deepEqual(w.replies, [])
})

test('two matching items do not send a note to an arbitrary one', async (t) => {
  t.mock.property(process, 'platform', 'darwin')
  const w = windowFixture(true)

  w.duplicate()
  assert.equal((await onAnnotation(w.core, 'Escreva “Confira isso” perto de “Salvar”'))?.ok, false)
  assert.deepEqual(w.paintings, [])
})

test('a note avoids a button that appeared after locating its anchor', async (t) => {
  t.mock.property(process, 'platform', 'darwin')
  const w = windowFixture(true)

  w.revealButton()
  assert.equal((await onAnnotation(w.core, 'Escreva “Confira isso” perto de “Salvar”'))?.ok, true)
  assert.deepEqual(w.paintings, [[{ op: 'text', x: 44, y: 150, text: 'Confira isso' }]])
})
