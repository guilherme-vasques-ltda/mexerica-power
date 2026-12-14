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
mock.module('./state', () => ({ useConnectAiLinks: () => [], setConnectAiLinks: assert.fail }))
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
  [...body.querySelectorAll('button[role="radio"]')].find((element) =>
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
}

afterEach(async () => {
  await act(async () => root.unmount())
  queryClient.clear()
  dropDraft()
  installs = []
  local = null
})

test('a clean computer without OpenCode never says Mexerica AI is ready, and says why', async () => {
  local = computer({ installed: false })
  await show()
  assert.ok(!card()?.textContent.includes('Ready with your account'))
  assert.ok(card()?.textContent.includes('Needs OpenCode on this computer'))
  await click(card())
  assert.ok(
    body.textContent.includes(
      'Mexerica AI runs through OpenCode, a third-party tool that is not on this computer.',
    ),
  )
  assert.ok(body.textContent.includes('package opencode-ai'))
  assert.ok(body.textContent.includes('Nothing is installed until you press it.'))
  assert.ok(!body.textContent.includes('Mexerica Engine'), body.textContent)
  assert.equal(installs.length, 0)
})

test('the way out is an Install OpenCode button the person presses; nothing installs by itself', async () => {
  local = computer({ installed: false })
  await show()
  await click(card())
  assert.equal(installs.length, 0)
  await click(button('Install OpenCode'))
  assert.deepEqual(installs, ['opencode'])
})

test('with OpenCode on the computer the card is ready as before and offers no install', async () => {
  local = computer({ installed: true, loggedIn: true })
  await show()
  assert.ok(card()?.textContent.includes('Ready with your account'))
  await click(card())
  assert.equal(button('Install OpenCode'), undefined)
})

test('while the computer still checks, the card does not flash a blocker', async () => {
  local = computer(undefined)
  await show()
  assert.ok(card()?.textContent.includes('Ready with your account'))
})

test('OpenCode installed but not signed in is not missing: no blocker, no install offered', async () => {
  local = computer({ installed: true, loggedIn: false })
  await show()
  assert.ok(card()?.textContent.includes('Ready with your account'))
  await click(card())
  assert.equal(button('Install OpenCode'), undefined)
  assert.equal(installs.length, 0)
})
