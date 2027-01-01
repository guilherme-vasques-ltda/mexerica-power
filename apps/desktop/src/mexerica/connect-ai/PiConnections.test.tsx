import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PiConnectionRow } from '../../../shared/mexerica/pi-connections'
import type { EngineSetup } from '../engine/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
  Event: dom.Event,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { notifyManager } = await import('@tanstack/react-query')

notifyManager.setScheduler(queueMicrotask)

let runtimeId: string | null = 'pi-here'
let engineRemoval = false
let connections: PiConnectionRow[] = []
const calls: unknown[][] = []
const row = (id: string, name: string): PiConnectionRow => ({
  id,
  name,
  card: 'other',
  host: 'ai.example',
  models: 2,
  ready: true,
})

Object.assign(dom, {
  api: {
    engineEnabled: async () => true,
    mexericaQueueCapabilities: async () => ({
      queueFirst: false,
      reorder: false,
      computerWait: false,
      ...(engineRemoval && { engineRemoval: true }),
    }),
    mexericaAiModels: async () => [],
    engineOffer: async () => ({ build: 'test', profiles: [] }),
    engineConnect: async (...args: unknown[]) => {
      calls.push(['engine', ...args])

      return { runtimeId: 'engine' }
    },
    mexericaModelCheck: async () => ({ status: 'ok', models: ['m1'] }),
    piConnections: async () => ({ runtimeId, connections }),
    piConnect: async (setup: EngineSetup) => {
      calls.push(['pi', setup])
      connections = [...connections, row('key-new', setup.label)]

      return { runtimeId: 'pi-here' }
    },
    piConnectionRename: async (...args: unknown[]) => void calls.push(['rename', ...args]),
    piConnectionKey: async (...args: unknown[]) => void calls.push(['key', ...args]),
    piConnectionRemove: async (id: string) => {
      calls.push(['remove', id])
      connections = connections.filter((item) => item.id !== id)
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
  useConnectAiCard: () => {},
  useLegacyAiLinks: () => ({ data: [] }),
}))
mock.module('./bots', () => ({ useBotsOn: () => [] }))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { dropDraft } = await import('./connectAiDraft')
const { ConnectAiSection } = await import('./ConnectAiSection')
const body = dom.document.body
const container = dom.document.createElement('div')

body.append(container)
let root: ReturnType<typeof createRoot>
const button = (name: string) =>
  [...body.querySelectorAll('button')].findLast((item) => item.textContent === name)
const starting = (name: string) =>
  [...body.querySelectorAll('button')].find((item) => item.textContent.includes(name))
const click = (element: { click(): void } | undefined | null) =>
  act(async () => {
    assert.ok(element)
    element.click()
  })
const type = (input: HTMLInputElement | null, text: string) =>
  act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    assert.ok(input && setValue)
    setValue.call(input, text)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })

async function show() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ConnectAiSection teamId="team" />))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  dropDraft()
  calls.length = 0
  connections = []
  runtimeId = 'pi-here'
})

test('two connections to one service are listed apart, and each is changed by its own id', async () => {
  connections = [row('key-one', 'Work'), row('key-two', 'Home')]
  await show()
  assert.ok(starting('Work'))
  await click([...body.querySelectorAll('button')].find((b) => b.textContent.startsWith('Home')))
  await click(button('Replace key'))
  await type(body.querySelector<HTMLInputElement>('input[type="password"]'), 'new-key-000')
  await click(button('Save'))
  assert.deepEqual(calls, [['key', 'key-two', 'new-key-000']])
  assert.ok(!body.textContent.includes('new-key-000'))
  await click(button('Remove'))
  await click(button('Remove'))
  assert.deepEqual(calls.at(-1), ['remove', 'key-two'])
})

test('a Google connection asks for its own declaration, and any other for none', async () => {
  const asked: unknown[][] = []

  Object.assign((dom as unknown as { api: object }).api, {
    googleAccessRead: async (...args: unknown[]) => {
      asked.push(args)

      return { status: 'missing', termsVersion: 'v1', billing: 'unknown', privateAllowed: false }
    },
  })
  connections = [{ ...row('key-g', 'Gemini'), card: 'google' }, row('key-one', 'Work')]
  await show()
  await click(starting('Gemini'))
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)))
  assert.deepEqual(asked, [['team', 'key-g']])
  assert.ok(button('Declare professional use'))
  await click(button('Connect your AI'))
  await click(starting('Work'))
  assert.ok(!button('Declare professional use'))
  assert.equal(asked.length, 1)
})

async function connectDeepSeek() {
  await show()
  await click(button('Add connection'))
  await click(starting('DeepSeek'))
  await type(body.querySelector<HTMLInputElement>('input[type="password"]'), 'typed-key-000')
  await click(button('Fetch models'))
  await click(button('Test key'))
  await click(button('Connect'))
}

test('a new key goes to this computer’s own agent, which then lists it', async () => {
  await connectDeepSeek()
  assert.equal(calls.length, 1)
  const [to, setup] = calls[0] as [string, EngineSetup]

  assert.equal(to, 'pi')
  assert.equal(setup.card, 'deepseek')
  assert.equal(setup.value?.apiKey, 'typed-key-000')
  assert.ok(starting('DeepSeek'))
  assert.ok(!body.innerHTML.includes('typed-key-000'))
})

test('retiring the engine, a new key never goes into it, with or without that agent', async () => {
  engineRemoval = true
  runtimeId = null
  await connectDeepSeek()
  assert.deepEqual(calls, [])
  engineRemoval = false
})

test('without that agent a new key goes to the engine inside the app, as before', async () => {
  runtimeId = null
  await connectDeepSeek()
  assert.deepEqual(
    calls.map(([to]) => to),
    ['engine'],
  )
})
