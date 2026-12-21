import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'

import type { RuntimeInstance } from '../../types/runtime'

const dom = new Window()

Object.assign(dom, { api: {} })
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { modelPlaces } = await import('./topicModels')

function agent(id: string, provider: string, more: Partial<RuntimeInstance> = {}): RuntimeInstance {
  return {
    id,
    provider: provider as RuntimeInstance['provider'],
    label: id,
    status: 'active',
    kind: 'managed',
    createdAt: '2026-12-01T00:00:00Z',
    ...more,
  }
}

const claude = agent('claude-cloud', 'claude-code')
const native = agent('native-cloud', 'mexerica-engine')
const otherNative = agent('native-other', 'mexerica-engine')

test('the built-in AI is offered only on the connection the server proved for the Bot', () => {
  const ids = (places: { runtimeId: string }[]) => places.map((place) => place.runtimeId).sort()
  const all = [claude, native, otherNative]

  assert.deepEqual(ids(modelPlaces(all, new Map(), undefined)), ['claude-cloud'])
  assert.deepEqual(ids(modelPlaces(all, new Map(), 'native-cloud')), [
    'claude-cloud',
    'native-cloud',
  ])
  assert.deepEqual(ids(modelPlaces(all, new Map(), 'gone')), ['claude-cloud'])
})
