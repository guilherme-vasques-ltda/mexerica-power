import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { mock, test } from 'bun:test'
import { renderToStaticMarkup } from 'react-dom/server'

import { queryKeys } from '../../lib/query/keys'

import type { RuntimeInstance } from '../../types/runtime'

const here = { userId: 'owner', deviceId: 'mac' }

mock.module('../availability', () => ({ MEXERICA_ENGINE_ENABLED: true }))
mock.module('./useEngineEnabled', () => ({ useEngineEnabled: () => true }))
mock.module('../../hooks/useThisComputer', () => ({ useThisComputer: () => here }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: here.userId }) }))
mock.module('../../views/settings/useAgentDevices', () => ({
  useAgentDevices: () => ({ list: { devices: [{ deviceId: here.deviceId, access: 'owner' }] } }),
}))
mock.module('../../views/settings/RuntimeSessionList', () => ({ RuntimeSessionList: () => null }))
mock.module('../../views/settings/RuntimeFallbackPicker', () => ({
  RuntimeFallbackPicker: () => <span>Fallback</span>,
}))
mock.module('../../views/settings/CustomProviderSettings', () => ({
  CustomProviderSettings: () => null,
}))

const { RuntimeInstanceCard } = await import('../../views/settings/RuntimeInstanceCard')
const { AgentUsageRow } = await import('../../views/settings/AgentUsageRow')

function settings(instance: RuntimeInstance) {
  const client = new QueryClient()

  if (instance.local?.online)
    client.setQueryData(queryKeys.runtimeStatus('team', instance.id), {
      online: true,
      configured: true,
      apiKey: true,
      authenticated: true,
      runtimeVersion: instance.local.engine?.version,
    })

  const render = (view: React.ReactElement) =>
    renderToStaticMarkup(<QueryClientProvider client={client}>{view}</QueryClientProvider>)

  return {
    details: render(<RuntimeInstanceCard teamId="team" instance={instance} isAdmin />),
    row: render(
      <AgentUsageRow
        teamId="team"
        instance={instance}
        quota={undefined}
        peak={undefined}
        selected
        onSelect={() => null}
      />,
    ),
  }
}

function profile(online: boolean): RuntimeInstance {
  return {
    id: online ? 'online' : 'offline',
    label: 'My connection',
    provider: 'mexerica-engine',
    kind: 'local',
    status: 'active',
    createdAt: '',
    local: {
      deviceId: here.deviceId,
      ownerUserId: here.userId,
      deviceLabel: 'Computer',
      agentLabel: 'My connection',
      online,
      signedIn: online,
      engine: { origin: 'embedded', version: '1.8.0' },
    },
  }
}

for (const online of [true, false]) {
  test(`an ${online ? 'online' : 'offline'} embedded profile is managed in Connect your AI`, () => {
    const { details, row } = settings(profile(online))

    assert.equal(/click to rename|Manage|Sign in|Fallback/u.test(details), false)
    assert.ok(details.includes('Connect your AI'))
    assert.equal(details.match(/1\.8\.0/gu)?.length, 1)
    for (const html of [row, details]) {
      assert.ok(html.includes('My connection'))
      assert.ok(html.includes('Built-in engine — included and tested'))
      assert.ok(html.includes('Version 1.8.0'))
    }
  })
}

test('external OpenCode retains its own controls and reported version', () => {
  const external = profile(true)

  external.provider = 'opencode'
  assert.ok(external.local)
  external.local.engine = { origin: 'external', version: '2.0.0' }
  const { details, row } = settings(external)

  assert.ok(details.includes('click to rename'))
  assert.ok(details.includes('Manage My connection'))
  assert.ok(details.includes('>Manage<'))
  assert.ok(details.includes('Fallback'))
  for (const html of [row, details]) {
    assert.ok(html.includes('OpenCode — installed on this computer'))
    assert.ok(html.includes('Version 2.0.0'))
  }
})

test('a profile on another computer does not link to local cards', () => {
  const remote = profile(false)

  assert.ok(remote.local)
  remote.local.deviceId = 'other'
  const { details } = settings(remote)

  assert.equal(/Connect your AI|click to rename|Manage|Sign in|Fallback/u.test(details), false)
  assert.ok(details.includes('Version 1.8.0'))
})
