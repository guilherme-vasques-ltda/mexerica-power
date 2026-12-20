import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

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

const models: string[] = []
let local: unknown = null
let installs: string[] = []
const supported = false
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
    localRuntimeInstallAgent: async (provider: string) => {
      installs.push(provider)

      return local
    },
  },
})
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => ({ deviceId: 'own' }) }))
mock.module('../../hooks/useLocalRuntimeState', () => ({ useLocalRuntimeState: () => local }))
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
const body = dom.document.body
const container = dom.document.createElement('div')

body.append(container)
let root: ReturnType<typeof createRoot>

const card = () =>
  [...body.querySelectorAll('button')].find((element) =>
    element.textContent.startsWith('Mexerica AI'),
  )
const button = (name: string) =>
  [...body.querySelectorAll('button')].find((element) => element.textContent === name)
const click = (element: { click(): void } | undefined | null) =>
  act(async () => {
    assert.ok(element)
    element.click()
  })
const computer = (opencode: unknown) => ({
  userId: 'owner',
  agents: {
    opencode: { cli: opencode },
    'claude-code': { cli: { installed: false } },
    codex: { cli: { installed: false } },
  },
})

async function show() {
  root = createRoot(container as unknown as HTMLElement)
  await act(async () => root.render(<ConnectAiSection teamId="team" />))
  const add = button('Add connection')

  if (add) await act(async () => add.click())
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  dropDraft()
  installs = []
  local = null
})

test('unsupported servers never expose managed connections or install OpenCode', async () => {
  for (const installed of [false, true]) {
    local = computer({ installed, loggedIn: installed })
    await show()
    assert.equal(card(), undefined)
    assert.equal(button('Install OpenCode'), undefined)
    assert.equal(button('Connect Mexerica AI'), undefined)
    assert.match(body.textContent, /This computer can’t connect an AI with a key right now/)
    assert.equal(body.querySelector('[role="radiogroup"]'), null)
    if (!installed) await act(async () => root.unmount())
  }
  assert.equal(installs.length, 0)
  assert.equal(offer.mock.calls.length, 0)
})
