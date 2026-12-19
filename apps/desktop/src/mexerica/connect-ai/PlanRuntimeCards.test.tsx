import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { PlanOpening } from './PlanRuntimeCards'
import type { RuntimeInstance } from '../../types/runtime'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const computer = {
  userId: 'owner',
  deviceId: 'fixture',
  label: 'Test computer',
  ownerUserId: 'owner',
  online: true,
  platform: 'darwin',
}
const opencode = 'legacy-key-runtime'
const seed = (
  provider: RuntimeInstance['provider'],
  id: string,
  signedIn: boolean,
): RuntimeInstance => ({
  provider,
  id,
  label: id,
  kind: 'local',
  status: 'active',
  createdAt: '',
  local: {
    deviceId: computer.deviceId,
    deviceLabel: computer.label,
    ownerUserId: computer.userId,
    online: true,
    signedIn,
    instanceId: id,
  },
})
let online = true
let picked: { provider: string; id?: string } | undefined

mock.module('../../hooks/useLocalRuntimeState', () => ({
  useLocalRuntimeState: () => ({
    userId: computer.userId,
    deviceId: computer.deviceId,
    connection: online ? 'online' : 'offline',
    agents: {},
  }),
}))
mock.module('../../views/settings/useAgentDevices', () => ({
  useAgentDevices: () => ({ list: { devices: [{ ...computer, online }] }, reload: async () => {} }),
}))
mock.module('../../hooks/useRuntimeInstances', () => ({
  RUNTIME_INSTANCES_CHANGED: 'fixture',
  useRuntimeInstances: () => ({
    instances: [
      seed('opencode', opencode, true),
      seed('claude-code', 'owned-claude', true),
      seed('grok', 'owned-grok', false),
    ],
  }),
}))
mock.module('./state', () => ({
  useLegacyAiLinks: () => ({
    data: [{ runtimeId: opencode, instanceId: opencode, card: 'maritaca' }],
  }),
  useConnectAiCard: () => undefined,
}))
mock.module('../../views/settings/BoxAgentSetup', () => ({
  BoxAgentSetup: ({ provider }: { provider: string }) => {
    picked = { provider }

    return <div role="dialog">Setup</div>
  },
}))
mock.module('../../views/settings/RuntimeLoginDialog', () => ({
  RuntimeLoginDialog: ({ instance }: { instance: RuntimeInstance }) => {
    picked = { provider: instance.provider, id: instance.id }

    return <div role="dialog">Sign-in</div>
  },
}))

const { createRoot } = await import('react-dom/client')
const { PlanRuntimeCards } = await import('./PlanRuntimeCards')

async function show(
  run: (node: ReturnType<typeof dom.document.createElement>) => Promise<void>,
  onOpen?: (opening: PlanOpening) => void,
) {
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)

  picked = undefined
  dom.document.body.append(node)
  try {
    await act(async () => root.render(<PlanRuntimeCards teamId="team" onOpen={onOpen} />))
    await run(node)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
}

test('plans show separate programs, not providers of API keys or their old runtimes', async () => {
  await show(async (node) => {
    assert.equal(node.querySelectorAll('li').length, 8)
    assert.doesNotMatch(node.textContent ?? '', /Maritaca|OpenRouter|\bPi\b|Engine/u)
    assert.match(node.textContent ?? '', /Claude CodeConnected/u)
    assert.match(node.textContent ?? '', /OpenCodeNot connected/u)
    assert.equal(picked, undefined)
    const button = node.querySelector<HTMLButtonElement>('button[aria-label="Connect OpenCode"]')

    assert.ok(button)
    await act(async () => button.click())
    assert.deepEqual(picked, { provider: 'opencode' })
  })
})

test('an existing runtime uses its own sign-in and an offline computer cannot start another setup', async () => {
  await show(async (node) => {
    const button = node.querySelector<HTMLButtonElement>('button[aria-label="Connect Grok Build"]')

    assert.ok(button)
    await act(async () => button.click())
    assert.deepEqual(picked, { provider: 'grok', id: 'owned-grok' })
  })
  online = false
  try {
    await show(async (node) => {
      const buttons = [...node.querySelectorAll('button')]

      assert.ok(buttons.length > 0 && buttons.every((button) => button.disabled))
      assert.equal(picked, undefined)
    })
  } finally {
    online = true
  }
})

test('on a page, a subscription opens there instead of in a dialog', async () => {
  const opened: PlanOpening[] = []

  await show(
    async (node) => {
      const grok = node.querySelector<HTMLButtonElement>('button[aria-label="Connect Grok Build"]')
      const codex = node.querySelector<HTMLButtonElement>('button[aria-label="Connect Codex"]')

      assert.ok(grok && codex)
      await act(async () => grok.click())
      await act(async () => codex.click())
      assert.equal(picked, undefined)
      assert.equal(node.querySelector('[role="dialog"]'), null)
    },
    (opening) => opened.push(opening),
  )
  assert.deepEqual(
    opened.map(({ teamId, provider, signIn }) => [teamId, provider, signIn?.id]),
    [
      ['team', 'grok', 'owned-grok'],
      ['team', 'codex', undefined],
    ],
  )
  assert.equal(opened[1]?.device.deviceId, 'fixture')
})
