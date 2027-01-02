import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentDevice } from '../../api/device-types'
import type { RuntimeInstance } from '../../types/runtime'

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

let finish: (result: unknown) => void = () => {}

mock.module('../../views/settings/BoxAgentSetup', () => ({
  BoxAgentSetup: ({ onDone }: { onDone: typeof finish }) => {
    finish = onDone

    return null
  },
}))
mock.module('../../views/settings/RuntimeLoginDialog', () => ({
  RuntimeLoginDialog: ({ onClose }: { onClose: typeof finish }) => {
    finish = onClose

    return null
  },
}))

const { createRoot } = await import('react-dom/client')
const { useAgentSetup } = await import('./useAgentSetup')
const { newChatChoiceKey, readNewChatChoice, saveNewChatChoice } =
  await import('../../components/agent/panel/newChatChoice')

const device = { deviceId: 'cloud', label: 'Cloud' } as AgentDevice
const signedOut = {
  id: 'codex-1',
  provider: 'codex',
  label: 'Codex',
  status: 'active',
  kind: 'local',
  local: { ownerUserId: 'o', deviceId: 'cloud', deviceLabel: 'Cloud', signedIn: false },
} as RuntimeInstance

async function connect(agents: RuntimeInstance[], result: unknown) {
  const key = newChatChoiceKey('team', 'bot')
  const done: (string | null)[] = []
  let setup: ReturnType<typeof useAgentSetup> | undefined
  const Probe = () => {
    setup = useAgentSetup('team', (id) => done.push(id))

    return setup.dialog
  }
  const root = createRoot(document.createElement('div'))

  saveNewChatChoice(key, { runtimeId: 'free', pick: { model: 'free-model' } })
  await act(async () => root.render(<Probe />))
  await act(async () => setup?.add(device, agents, 'codex'))
  await act(async () => finish(result))
  await act(async () => root.unmount())

  return { done, next: readNewChatChoice(key) }
}

test('the next new Agent starts on the AI that was just connected', async () => {
  assert.deepEqual(await connect([], 'added'), { done: ['added'], next: { runtimeId: 'added' } })
  assert.deepEqual(await connect([signedOut], true), {
    done: ['codex-1'],
    next: { runtimeId: 'codex-1' },
  })
})

test('leaving without connecting keeps the earlier choice', async () => {
  for (const [agents, result] of [
    [[], null],
    [[signedOut], false],
  ] as const)
    assert.deepEqual(await connect([...agents], result), {
      done: [null],
      next: { runtimeId: 'free', pick: { model: 'free-model' } },
    })
})
