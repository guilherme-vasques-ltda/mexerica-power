import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { notifyManager } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

// A fictitious account and engine: nothing here reaches a server or a real program.
const engines = { enabled: true, checking: false, scanning: false, engines: [] }
let profiles: unknown[] = []
const connects: unknown[] = []

Reflect.set(dom, 'api', {
  engineEnabled: async () => true,
  engineOffer: async () => ({ build: '1.8.0', profiles }),
  mexericaAiModels: async () => ['fake-model'],
  engineConnect: async (team: string, setup: unknown) => {
    connects.push({ team, setup })
    profiles = [
      {
        instanceId: 'fake',
        primary: true,
        label: 'Mexerica AI',
        card: 'mexerica',
        model: 'fake-model',
        kind: 'managed',
        ready: true,
        runtimeId: 'rt',
      },
    ]

    return profiles[0]
  },
  mexericaEngineUpdates: async () => engines,
  onMexericaEngineUpdates: () => () => {},
  mexericaEngineUpdatesScan: async () => engines,
  localRuntimeRefresh: async () => null,
})
const availability = await import('../availability')

mock.module('../availability', () => ({ ...availability, MEXERICA_ENGINE_ENABLED: true }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('../connect-ai/state', () => ({
  useConnectAiLinks: () => [],
  useConnectAiCard: () => undefined,
  useLegacyAiLinks: () => ({ data: [] }),
}))
mock.module('../connect-ai/ConnectAiSection', () => ({
  ConnectAiSection: () => createElement('div', { id: 'cards' }, 'cards'),
}))

const { AiForBotsSection } = await import('./AiForBotsSection')
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}
const button = (container: { querySelectorAll: (s: string) => Iterable<Element> }, text: string) =>
  [...container.querySelectorAll('button')].find((b) => b.textContent === text)

test('one screen: what works now, a pay-per-use account, and a plan already paid for', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(createElement(AiForBotsSection, { teamId: 'team', onOpenThisComputer: () => {} }))
      await settle()
    })
    const text = container.textContent

    assert.match(text, /AI for Bots/)
    assert.match(text, /Mexerica AI comes with the app/)
    assert.match(text, /Use a pay-per-use AI account \(API\)/)
    assert.match(text, /It is not a monthly plan/)
    assert.match(text, /Use an AI plan you already have/)
    assert.match(text, /Use an AI plan you already have.*OpenCode.*Not connected/s)
    assert.doesNotMatch(text, /\bPi\b|Engine|motor/u)
    assert.equal(container.querySelector('#cards'), null, 'the cards wait until asked')

    await act(async () => {
      button(container, 'Turn on Mexerica AI')?.dispatchEvent(
        new dom.MouseEvent('click', { bubbles: true }) as unknown as Event,
      )
      await settle()
    })
    assert.deepEqual(connects, [
      { team: 'team', setup: { card: 'mexerica', label: 'Mexerica AI', model: 'fake-model' } },
    ])
    assert.match(container.textContent, /Your Bots use Mexerica AI/)

    await act(async () => {
      button(container, 'Add a pay-per-use account')?.dispatchEvent(
        new dom.MouseEvent('click', { bubbles: true }) as unknown as Event,
      )
      await settle()
    })
    assert.ok(container.querySelector('#cards'))
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

test('saved Pi connections keep the provider list visible even when a key needs attention', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  profiles = [
    {
      instanceId: 'direct-profile',
      primary: true,
      label: 'Maritaca AI - Connection 1',
      card: 'maritaca',
      model: 'fake-model',
      kind: 'card',
      ready: false,
      runtimeId: 'direct-runtime',
    },
  ]
  queryClient.clear()
  try {
    await act(async () => {
      root.render(createElement(AiForBotsSection, { teamId: 'team', onOpenThisComputer: () => {} }))
      await settle()
    })
    assert.ok(container.querySelector('#cards'))
    assert.equal(button(container, 'Add a pay-per-use account'), undefined)
  } finally {
    await act(() => root.unmount())
    queryClient.clear()
    profiles = []
  }
})
