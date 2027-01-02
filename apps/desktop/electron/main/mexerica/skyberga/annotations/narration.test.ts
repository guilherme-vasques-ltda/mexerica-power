// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { narrateInk } from './narration.ts'

function setup(id: string | null = 'explanation') {
  type Speech = NonNullable<Parameters<typeof narrateInk>[0]['speech']>
  type Event = Parameters<Parameters<Speech['onEvent']>[0]>[0]
  const listeners = new Set<(event: Event) => void>()
  const parts = ['Um. Abrir.', 'Dois. Revisar.', 'Três. Salvar.']
  const state = { stops: 0, clears: 0, drawn: [] as (number | undefined)[] }
  const voice: Speech = {
    say: () => id,
    stop: () => {
      state.stops++
    },
    onEvent(listener) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
  }
  const signal = new AbortController()
  const first = narrateInk({
    speech: voice,
    parts,
    locale: 'pt-BR',
    signal: signal.signal,
    paint: async (part) => state.drawn.push(part) > 0,
    cancel: () => {
      state.clears++
    },
  })

  return {
    state,
    signal,
    first,
    emit(event: Event['event'], part: number, speechId = 'explanation') {
      for (const listener of listeners) listener({ speechId, part, event })
    },
  }
}

test('numbered marks follow the matching speech starts, once and in order', async () => {
  const r = setup()

  assert.deepEqual(r.state.drawn, [])
  r.emit('start', 0, 'another-reply')
  r.emit('start', 1)
  assert.deepEqual(r.state.drawn, [])
  r.emit('start', 0)
  assert.equal(await r.first, true)
  r.emit('start', 0)
  r.emit('start', 1)
  r.emit('end', 1)
  r.emit('start', 2)
  r.emit('end', 2)
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(r.state.drawn, [0, 1, 2])
  r.signal.abort()
  assert.equal(r.state.stops, 0)
})

test('voice off shows the whole explanation without waiting for events', async () => {
  const r = setup(null)

  assert.equal(await r.first, true)
  assert.deepEqual(r.state.drawn, [undefined])
})

test('speech cancellation clears the layer, and losing the layer stops speech', async () => {
  const cancelled = setup()

  cancelled.emit('cancelled', 1)
  cancelled.emit('start', 0)
  assert.equal(await cancelled.first, false)
  assert.deepEqual(cancelled.state, { drawn: [], clears: 1, stops: 0 })
  const lost = setup()

  lost.signal.abort()
  lost.emit('start', 0)
  assert.equal(await lost.first, false)
  assert.deepEqual(lost.state, { drawn: [], clears: 1, stops: 1 })
})
