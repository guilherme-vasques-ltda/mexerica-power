import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { EngineSetup } from '../engine/contract'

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

const writes: EngineSetup[] = []
let models: string[] = []
let connected: string | undefined
let supported = true
const offer = mock(async () => ({ build: 'test', profiles: [] }))

Object.assign(dom, {
  api: {
    engineEnabled: async () => supported,
    mexericaAiOffered: async () => true,
    mexericaAiModels: async (userId: string) => {
      assert.equal(userId, 'owner')

      return models
    },
    engineOffer: offer,
    engineConnect: async (team: string, setup: EngineSetup) => {
      assert.equal(team, 'team')
      writes.push(setup)

      return { runtimeId: 'managed-runtime' }
    },
  },
})
const availability = await import('../availability')

mock.module('../availability', () => ({ ...availability, MEXERICA_ENGINE_ENABLED: true }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => ({ deviceId: 'own' }) }))
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => null }))
mock.module('./state', () => ({
  useConnectAiLinks: () => [],
  useConnectAiCard: () => undefined,
  useLegacyAiLinks: () => ({ data: [] }),
  setConnectAiLinks: assert.fail,
}))
mock.module('./bots', () => ({ useBotsOn: () => [] }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { dropDraft } = await import('./connectAiDraft')
const { ConnectAiSection } = await import('./ConnectAiSection')
const { mexericaAiOfferQuery } = await import('./mexerica-ai-offer')
const body = dom.document.body
const container = dom.document.createElement('div')

body.append(container)
let root: ReturnType<typeof createRoot>

const button = (name: string) =>
  [...body.querySelectorAll('button')].find((element) => element.textContent === name)
const card = () =>
  [...body.querySelectorAll('button')].find((element) =>
    element.textContent.startsWith('Mexerica AI'),
  )
const trigger = () => body.querySelector<HTMLInputElement>('input[aria-label="Search models"]')
const click = (element: { click(): void } | undefined | null) =>
  act(async () => {
    assert.ok(element)
    element.click()
  })
const open = () =>
  act(async () => {
    const input = trigger()

    assert.ok(input)
    input.focus()
    input.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }) as unknown as Event,
    )
  })

async function show() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <ConnectAiSection
        teamId="team"
        onConnected={(runtimeId) => {
          connected = runtimeId
        }}
      />,
    ),
  )
  const add = button('Add connection')

  if (add) await act(async () => add.click())
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  dropDraft()
  writes.length = 0
  connected = undefined
  supported = true
  offer.mockClear()
})

test('a server without Engine support cannot connect managed AI', async () => {
  supported = false
  models = ['default-model']
  await show()
  assert.equal(card(), undefined)
  assert.equal(offer.mock.calls.length, 0)
  assert.equal(trigger(), null)
  assert.equal(button('Connect Mexerica AI'), undefined)
  assert.deepEqual(writes, [])
})

test('managed creation defaults to the first model and lets the user send another without a key', async () => {
  models = ['default-model', 'second-model', 'third-model']
  await show()
  await click(card())
  assert.equal(trigger()?.value, 'default-model')
  assert.equal(body.querySelector('input[type="password"]'), null)
  await open()
  const options = [...body.querySelectorAll<HTMLElement>('[role="option"]')]

  assert.deepEqual(
    options.map((option) => option.textContent),
    models,
  )
  const input = trigger()
  const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

  assert.ok(input && setValue)
  await act(async () => {
    setValue.call(input, 'THIRD')
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
  const matching = [...body.querySelectorAll<HTMLElement>('[role="option"]')]

  assert.deepEqual(
    matching.map((option) => option.textContent),
    ['third-model'],
  )
  await click(matching[0])
  assert.equal(trigger()?.value, 'third-model')
  await click(button('Connect Mexerica AI'))
  assert.deepEqual(writes, [{ card: 'mexerica', label: 'Mexerica AI', model: 'third-model' }])
  assert.equal(connected, 'managed-runtime')
})

test('refreshing a retired selection requires a new choice and never auto-selects the first one', async () => {
  models = ['default-model', 'second-model']
  await show()
  await click(card())
  await open()
  await click(body.querySelectorAll<HTMLElement>('[role="option"]')[1])
  assert.equal(trigger()?.value, 'second-model')
  models = ['default-model']
  await act(async () => queryClient.refetchQueries(mexericaAiOfferQuery('owner')))
  assert.equal(trigger()?.placeholder, 'Model unavailable')
  assert.equal(button('Connect Mexerica AI')?.disabled, true)
  assert.deepEqual(writes, [])
  await open()
  await click(body.querySelector<HTMLElement>('[role="option"]'))
  await click(button('Connect Mexerica AI'))
  assert.deepEqual(writes, [{ card: 'mexerica', label: 'Mexerica AI', model: 'default-model' }])
})

test('an empty managed offer does not expose a managed connection to create', async () => {
  models = []
  await show()
  assert.equal(card(), undefined)
  assert.equal(button('Connect Mexerica AI'), undefined)
})
