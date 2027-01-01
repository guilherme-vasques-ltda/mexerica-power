import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { LocalEngine } from '../engine/contract.ts'

Object.assign(globalThis, { window: { addEventListener() {} } })
const { nowStatus } = await import('./model.ts')

const cardName = (card: string) => (card === 'mexerica' ? 'Mexerica AI' : card)
const profile = (card: LocalEngine['profiles'][number]['card'], ready = true) =>
  ({
    instanceId: `id-${card}`,
    primary: true,
    label: cardName(card),
    card,
    model: 'm',
    kind: card === 'mexerica' ? 'managed' : 'card',
    ready,
    runtimeId: `rt-${card}`,
  }) as const
const offer = (profiles: LocalEngine['profiles']) => ({
  data: { build: '1.8.0', profiles },
  isLoading: false,
  isError: false,
})

test('Mexerica AI in the engine that comes with the app reads as working', () => {
  const status = nowStatus({
    engineEnabled: true,
    offer: offer([profile('openrouter'), profile('mexerica')]),
    links: [],
    cardName,
  })

  assert.deepEqual(status, { kind: 'mexerica' })
})

test('with the engine and nothing turned on yet, Mexerica AI is offered as included', () => {
  assert.deepEqual(nowStatus({ engineEnabled: true, offer: offer([]), links: [], cardName }), {
    kind: 'included',
  })
})

test('retiring the engine, Pi answers for whoever has nothing in it', () => {
  const base = { engineEnabled: true, offer: offer([]), links: [], cardName }
  const pi = { runtimeId: 'pi', connections: [], ai: true }

  assert.deepEqual(nowStatus({ ...base, pi }), { kind: 'mexerica' })
  assert.deepEqual(nowStatus({ ...base, pi: { ...pi, ai: false } }), { kind: 'choose' })
  assert.deepEqual(
    nowStatus({ ...base, pi: { ...pi, connections: [{ name: 'Work', ready: true }] } }),
    {
      kind: 'own',
      name: 'Work',
    },
  )
  assert.deepEqual(nowStatus({ ...base, offer: offer([profile('maritaca')]), pi }), {
    kind: 'own',
    name: 'maritaca',
  })
})

test('an own account in the engine is named', () => {
  assert.deepEqual(
    nowStatus({ engineEnabled: true, offer: offer([profile('maritaca')]), links: [], cardName }),
    { kind: 'own', name: 'maritaca' },
  )
})

test('an engine that does not answer reads as unavailable, a pending one as checking', () => {
  const base = { engineEnabled: true, links: [], cardName }

  assert.equal(
    nowStatus({ ...base, offer: { data: null, isLoading: false, isError: true } }).kind,
    'unavailable',
  )
  assert.equal(
    nowStatus({ ...base, offer: { data: undefined, isLoading: true, isError: false } }).kind,
    'checking',
  )
})

test('without the engine, a connected card names the AI and none asks to choose', () => {
  const none = { data: null, isLoading: false, isError: false }
  const link = { instanceId: 'x', runtimeId: 'rt', card: 'glm' as const }

  assert.deepEqual(nowStatus({ engineEnabled: false, offer: none, links: [link], cardName }), {
    kind: 'own',
    name: 'glm',
  })
  assert.deepEqual(nowStatus({ engineEnabled: false, offer: none, links: [], cardName }), {
    kind: 'choose',
  })
})
