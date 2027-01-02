import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { AgentDevice } from '../../api/device-types'
import type { LocalRuntimeSummary, RuntimeInstance } from '../../types/runtime'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  Event: dom.Event,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let instances: RuntimeInstance[] = []
let devices: AgentDevice[] = []

mock.module('../../hooks/useRuntimeInstances', () => ({
  RUNTIME_INSTANCES_CHANGED: 'changed',
  useRuntimeInstances: () => ({ instances, loading: false, error: null, refresh: () => {} }),
}))
mock.module('../../views/settings/useAgentDevices', () => ({
  useAgentDevices: () => ({ list: { devices }, error: false, reload: () => {} }),
}))
mock.module('../../views/settings/BoxAgentSetup', () => ({ BoxAgentSetup: () => null }))
mock.module('../../views/settings/RuntimeLoginDialog', () => ({ RuntimeLoginDialog: () => null }))

const { createRoot } = await import('react-dom/client')
const { CloudConnectAi } = await import('./CloudConnectAi')
const { CloudComputerRow } = await import('../computers/CloudComputerRow')

const signedInBy = { userId: 'o', at: '2030-01-01T00:00:00.000Z' }
const device = (access: AgentDevice['access']) =>
  ({
    deviceId: 'bought',
    label: 'Cloud',
    platform: 'linux',
    online: true,
    access,
    box: { provider: 'stock', state: 'running' },
  }) as AgentDevice
const agent = (provider: string, local: Partial<LocalRuntimeSummary> = {}) =>
  ({
    id: provider,
    provider,
    label: provider,
    status: 'active',
    kind: 'local',
    createdAt: '',
    local: { ownerUserId: 'o', deviceId: 'bought', deviceLabel: 'Cloud', signedIn: true, ...local },
  }) as RuntimeInstance

async function shown(node: React.ReactNode) {
  const container = document.createElement('div')
  const root = createRoot(container)

  await act(async () => root.render(node))
  const text = container.textContent ?? ''

  await act(async () => root.unmount())

  return text
}

const notice = (access: AgentDevice['access'], agents: RuntimeInstance[]) => {
  devices = [device(access)]
  instances = agents

  return shown(
    <CloudConnectAi teamId="team" deviceIds={['bought']}>
      <button type="button">Open computer</button>
    </CloudConnectAi>,
  )
}

test('a bought computer with only its free OpenCode asks for an AI', async () => {
  const text = await notice('manage', [agent('opencode')])

  assert.ok(text.includes('Connect an AI to finish'))
  assert.ok(text.indexOf('Connect an AI|') < 0)
  assert.ok(text.endsWith('Connect an AIOpen computer'))
})

test('the notice goes once an AI is connected', async () => {
  for (const connected of [
    agent('claude-code'),
    agent('opencode', { instanceId: 'added', signedInBy }),
  ])
    assert.equal(await notice('manage', [connected]), 'Open computer')
  for (const idle of [
    agent('codex', { signedIn: false }),
    agent('opencode', { instanceId: 'added' }),
  ])
    assert.ok((await notice('manage', [idle])).includes('to finish'))
})

test('only who manages the computer is offered an AI for it', async () => {
  assert.equal(await notice('use', [agent('opencode')]), 'Open computer')
  const row = (access: AgentDevice['access'], agents: RuntimeInstance[] = []) =>
    shown(
      <CloudComputerRow
        teamId="team"
        device={device(access)}
        agents={agents}
        onSelect={() => {}}
        onChanged={() => {}}
      />,
    )

  assert.ok((await row('manage')).includes('New AI'))
  assert.ok(!(await row('use')).includes('New AI'))
  const own = agent('opencode', { instanceId: 'added', agentLabel: 'OpenCode 2', signedInBy })

  assert.ok((await row('manage', [agent('opencode'), own])).includes('OpenCode 2'))
  assert.ok(!(await row('manage', [agent('opencode')])).includes('OpenCode'))
})
